// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package cmd

import (
	"context"
	"fmt"
	"log/slog"
	"runtime/debug"

	"github.com/dagucloud/dagu/v2/internal/cmn/logger"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

// recoverUnary answers a unary call that panics with Internal, so that the
// panic ends only that call. It logs to the logger of logCtx.
func recoverUnary(logCtx context.Context) grpc.UnaryServerInterceptor {
	return func(ctx context.Context, req any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (resp any, err error) {
		defer func() {
			if recovered := recover(); recovered != nil {
				resp, err = nil, callPanicError(logCtx, info.FullMethod, recovered)
			}
		}()
		return handler(ctx, req)
	}
}

// recoverStream does for a streaming call what recoverUnary does for a unary
// one.
func recoverStream(logCtx context.Context) grpc.StreamServerInterceptor {
	return func(srv any, ss grpc.ServerStream, info *grpc.StreamServerInfo, handler grpc.StreamHandler) (err error) {
		defer func() {
			if recovered := recover(); recovered != nil {
				err = callPanicError(logCtx, info.FullMethod, recovered)
			}
		}()
		return handler(srv, ss)
	}
}

// Panic values may contain credentials or request data. Log only their
// type and the stack and return a generic failure to the caller.
func callPanicError(logCtx context.Context, method string, recovered any) error {
	logger.Error(logCtx, "Coordinator call panicked",
		slog.String("method", method),
		slog.String("panicType", fmt.Sprintf("%T", recovered)),
		slog.String("stack", string(debug.Stack())),
	)
	return status.Error(codes.Internal, "the coordinator failed to handle the call")
}
