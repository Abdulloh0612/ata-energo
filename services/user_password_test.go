package services

import (
	"context"
	"testing"

	"ata-energo/db/repositories"
	"ata-energo/types"
	"golang.org/x/crypto/bcrypt"
)

type passwordTestUsers struct {
	repositories.UserRepository
	user types.User
}

func (*passwordTestUsers) UsernameTaken(context.Context, string, int64) (bool, error) {
	return false, nil
}

func (r *passwordTestUsers) GetByID(context.Context, int64) (*types.User, error) {
	u := r.user
	return &u, nil
}

func (r *passwordTestUsers) Create(_ context.Context, u *types.User) error {
	u.ID = 1
	r.user = *u
	return nil
}

func (r *passwordTestUsers) Update(_ context.Context, u *types.User) error {
	r.user = *u
	return nil
}

func TestEmployeeShortPassword(t *testing.T) {
	ctx := context.Background()
	repo := &passwordTestUsers{}
	users := NewUserService(repo, nil)
	login, password, empty := "fixture", "4", ""
	if _, err := users.Create(ctx, types.UserWrite{Username: &login}); err == nil {
		t.Fatal("creation accepted a missing password")
	}
	if _, err := users.Create(ctx, types.UserWrite{Username: &login, Password: &password}); err != nil {
		t.Fatal(err)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(repo.user.PasswordHash), []byte(password)); err != nil {
		t.Fatal(err)
	}
	password = "xy"
	if _, err := users.Update(ctx, 1, types.UserWrite{Password: &password}); err != nil {
		t.Fatal(err)
	}
	hash := repo.user.PasswordHash
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)); err != nil {
		t.Fatal(err)
	}
	if _, err := users.Update(ctx, 1, types.UserWrite{Password: &empty}); err != nil {
		t.Fatal(err)
	}
	if repo.user.PasswordHash != hash {
		t.Fatal("an empty password changed the stored hash")
	}
}
