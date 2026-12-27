// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package mcp

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/dagucloud/dagu/v2/internal/audit"
	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/service/frontend/extauthz"
	mcpsdk "github.com/modelcontextprotocol/go-sdk/mcp"
)

const (
	// sessionIdleTimeout is how long a session may go without a request in
	// flight before the server ends it.
	sessionIdleTimeout = time.Hour

	sessionIDHeader = "Mcp-Session-Id"
)

// withSessions binds each session to its caller and ends it after timeout
// with no requests in flight. An open event stream is a request, so a client
// listening for notifications keeps its session however long it sends
// nothing. A client that disappears without ending its session releases it,
// and with it its resource subscriptions. The SDK's own idle timeout counts
// only POST requests, so it would end sessions that are still listening.
func withSessions(next http.Handler, server *mcpsdk.Server, timeout time.Duration) http.Handler {
	idle := &idleSessions{server: server, timeout: timeout, sessions: make(map[string]*idleSession)}
	server.AddReceivingMiddleware(idle.trackInitialized)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get(sessionIDHeader)
		caller := sessionCallerOf(r)
		if id == "" {
			ctx := context.WithValue(r.Context(), initializingCaller{}, caller)
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}
		if !idle.begin(id, caller) {
			// The SDK retains the initializing request's context for future
			// calls. Changed access must force a fresh initialization.
			http.Error(w, "session not found", http.StatusNotFound)
			return
		}
		defer idle.end(id)
		next.ServeHTTP(w, r)
	})
}

type initializingCaller struct{}

// Only retain access information, never raw credentials or a mutable user.
// The authentication middleware also sets the effective user for API keys.
type sessionCaller struct {
	identity   sessionIdentity
	projects   []auth.ProjectGrant
	workspaces *auth.WorkspaceAccess
}

type sessionIdentity struct {
	userID, apiKeyID            string
	hasUser, hasKey             bool
	role                        auth.Role
	subject                     extauthz.Subject
	projectID, projectName      string
	requestedProject, workspace string
}

func sessionCallerOf(r *http.Request) sessionCaller {
	ctx := r.Context()
	var c sessionCaller
	if user, _ := auth.UserFromContext(ctx); user != nil {
		c.identity.hasUser = true
		c.identity.userID, c.identity.role = user.ID, user.Role
		c.projects = user.ProjectGrants
		c.workspaces = user.WorkspaceAccess
	}
	if key, _ := auth.APIKeyFromContext(ctx); key != nil {
		c.identity.hasKey, c.identity.apiKeyID = true, key.ID
	}
	c.identity.subject, _ = extauthz.SubjectFromContext(ctx)
	if src, ok := audit.SourceContextFromContext(ctx); ok {
		c.identity.projectID, c.identity.projectName = src.ProjectID, src.ProjectName
		c.identity.workspace = src.ResolvedWorkspace
	}
	// A project on the endpoint must stay stable. Tools still authorize
	// their own project through API.InProject on each call.
	c.identity.requestedProject = strings.TrimSpace(r.URL.Query().Get(fieldProject))
	return c
}

func (c sessionCaller) equal(other sessionCaller) bool {
	return c.identity == other.identity &&
		auth.ProjectGrantsEqual(c.projects, other.projects) &&
		auth.WorkspaceAccessEqual(c.workspaces, other.workspaces)
}

// idleSessions tracks the requests in flight for each session, keyed by
// session ID.
type idleSessions struct {
	server  *mcpsdk.Server
	timeout time.Duration

	mu       sync.Mutex
	sessions map[string]*idleSession
}

type idleSession struct {
	caller   sessionCaller
	inFlight int
	timer    *time.Timer
	// gen identifies the current idle period, so a timer that fires after a
	// request began does not end the session.
	gen uint64
	// ending is set while the session is being closed.
	ending bool
}

// Register the owner before the SDK sends the session ID. Only the stateful
// transport sets initializingCaller; the server also handles stateless calls.
func (s *idleSessions) trackInitialized(next mcpsdk.MethodHandler) mcpsdk.MethodHandler {
	return func(ctx context.Context, method string, req mcpsdk.Request) (mcpsdk.Result, error) {
		result, err := next(ctx, method, req)
		if method == "initialize" && err == nil {
			if caller, ok := ctx.Value(initializingCaller{}).(sessionCaller); ok {
				s.track(req.GetSession().ID(), caller)
			}
		}
		return result, err
	}
}

func (s *idleSessions) track(id string, caller sessionCaller) {
	caller.projects = slices.Clone(caller.projects)
	caller.workspaces = auth.CloneWorkspaceAccess(caller.workspaces)
	s.mu.Lock()
	defer s.mu.Unlock()
	if id == "" || s.sessions[id] != nil {
		return
	}
	session := &idleSession{caller: caller}
	s.sessions[id] = session
	s.startIdle(id, session)
}

func (s *idleSessions) begin(id string, caller sessionCaller) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, ok := s.sessions[id]
	if !ok || session.ending || !session.caller.equal(caller) {
		return false
	}
	if session.timer != nil {
		session.timer.Stop()
		session.timer = nil
	}
	session.gen++
	session.inFlight++
	return true
}

// end records that a request of session id finished, and starts its idle time
// when no other request is in flight.
func (s *idleSessions) end(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, ok := s.sessions[id]
	if !ok {
		return
	}
	session.inFlight--
	if session.inFlight > 0 {
		return
	}
	s.startIdle(id, session)
}

// startIdle must be called with mu held.
func (s *idleSessions) startIdle(id string, session *idleSession) {
	gen := session.gen
	session.timer = time.AfterFunc(s.timeout, func() { s.expire(id, session, gen) })
}

// expire ends session id if it has stayed idle since idle period gen began.
func (s *idleSessions) expire(id string, session *idleSession, gen uint64) {
	s.mu.Lock()
	if s.sessions[id] != session || session.gen != gen || session.inFlight > 0 {
		s.mu.Unlock()
		return
	}
	session.ending = true
	s.mu.Unlock()
	if ended := s.find(id); ended != nil {
		_ = ended.Close()
	}
	s.mu.Lock()
	delete(s.sessions, id)
	s.mu.Unlock()
}

func (s *idleSessions) find(id string) *mcpsdk.ServerSession {
	for session := range s.server.Sessions() {
		if session.ID() == id {
			return session
		}
	}
	return nil
}
