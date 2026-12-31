// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

//go:build ignore

// Seed the isolated Playwright stack with existing accounts. The live
// users API does not provision password accounts.
package main

import (
	"context"
	"log"
	"os"

	"github.com/dagucloud/dagu/v2/internal/auth"
	"github.com/dagucloud/dagu/v2/internal/persis/file"
	"github.com/dagucloud/dagu/v2/internal/persis/store"
	authservice "github.com/dagucloud/dagu/v2/internal/service/auth"
)

func main() {
	if len(os.Args) != 3 {
		log.Fatal("expected a fresh users directory and admin name")
	}
	if err := os.Mkdir(os.Args[1], 0o700); err != nil {
		log.Fatal(err)
	}
	users, err := store.NewUserStore(file.NewCollection(os.Args[1], file.WithIndentedJSON()))
	if err != nil {
		log.Fatal(err)
	}
	ctx := context.Background()
	service := authservice.New(users, authservice.Config{})
	if _, err := service.CreateUser(ctx, authservice.CreateUserInput{
		Username: os.Args[2], Password: os.Getenv("DAGU_E2E_ADMIN_PASSWORD"), Role: auth.RoleAdmin,
	}); err != nil {
		log.Fatal(err)
	}
	// Each test resets its role account's password before signing in.
	for _, role := range []auth.Role{auth.RoleViewer, auth.RoleOperator, auth.RoleDeveloper, auth.RoleManager} {
		if err := users.Create(ctx, auth.NewUser("e2e-"+string(role), "", role)); err != nil {
			log.Fatal(err)
		}
	}
}
