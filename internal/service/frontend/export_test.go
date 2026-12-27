// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package frontend

import "net"

// WithTunnelForTest serves a local listener instead of opening a tunnel.
func WithTunnelForTest(listener net.Listener) ServerOption {
	return func(s *Server) {
		s.tunnel = testTunnel{listener: listener}
	}
}

type testTunnel struct{ listener net.Listener }

func (testTunnel) PublicURL() string        { return "" }
func (t testTunnel) Listener() net.Listener { return t.listener }
