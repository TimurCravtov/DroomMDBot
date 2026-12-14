package store

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
)

func open(t *testing.T) *Store {
	t.Helper()
	s, err := Open(filepath.Join(t.TempDir(), "sub", "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

var ctx = context.Background()

func TestSaveAndListPlaces(t *testing.T) {
	s := open(t)

	home, err := s.SavePlace(ctx, "tg:1", Place{Kind: "home", Label: "Home", Lat: 47.02, Lng: 28.83, Address: "Str. X 1"})
	if err != nil {
		t.Fatal(err)
	}
	if home.ID == "" {
		t.Error("saved place has no id")
	}
	if _, err := s.SavePlace(ctx, "tg:1", Place{Kind: "custom", Label: "Gym", Icon: "gym", Lat: 47.01, Lng: 28.84}); err != nil {
		t.Fatal(err)
	}

	got, err := s.Places(ctx, "tg:1")
	if err != nil || len(got) != 2 {
		t.Fatalf("places = %+v err=%v, want 2", got, err)
	}
	if got[0].Kind != "home" || got[0].Address != "Str. X 1" || got[1].Icon != "gym" {
		t.Errorf("fields were not kept: %+v", got)
	}
}

func TestHomeAndWorkAreReplacedCustomPlacesAccumulate(t *testing.T) {
	s := open(t)
	s.SavePlace(ctx, "tg:1", Place{Kind: "home", Label: "Old", Lat: 1, Lng: 1})
	s.SavePlace(ctx, "tg:1", Place{Kind: "home", Label: "New", Lat: 2, Lng: 2})
	s.SavePlace(ctx, "tg:1", Place{Kind: "custom", Label: "A", Lat: 3, Lng: 3})
	s.SavePlace(ctx, "tg:1", Place{Kind: "custom", Label: "B", Lat: 4, Lng: 4})

	got, _ := s.Places(ctx, "tg:1")
	homes, customs := 0, 0
	for _, p := range got {
		switch p.Kind {
		case "home":
			homes++
			if p.Label != "New" {
				t.Errorf("home = %q, want the newer one", p.Label)
			}
		case "custom":
			customs++
		}
	}
	if homes != 1 || customs != 2 {
		t.Errorf("homes=%d customs=%d, want 1 and 2", homes, customs)
	}
}

func TestUsersAreIsolated(t *testing.T) {
	s := open(t)
	mine, _ := s.SavePlace(ctx, "tg:1", Place{Kind: "custom", Label: "Mine", Lat: 1, Lng: 1})
	s.SavePlace(ctx, "tg:2", Place{Kind: "custom", Label: "Theirs", Lat: 2, Lng: 2})

	if got, _ := s.Places(ctx, "tg:2"); len(got) != 1 || got[0].Label != "Theirs" {
		t.Errorf("user 2 sees %+v", got)
	}
	// Deleting by id only works for the owner.
	if ok, _ := s.DeletePlace(ctx, "tg:2", mine.ID); ok {
		t.Error("user 2 deleted user 1's place")
	}
	if ok, _ := s.DeletePlace(ctx, "tg:1", mine.ID); !ok {
		t.Error("owner could not delete their place")
	}
	if ok, _ := s.DeletePlace(ctx, "tg:1", mine.ID); ok {
		t.Error("deleting twice should report nothing removed")
	}
}

func TestValidationRejectsBadInput(t *testing.T) {
	s := open(t)
	long := make([]rune, 81)
	for i := range long {
		long[i] = 'x'
	}
	bad := map[string]Place{
		"unknown kind": {Kind: "pin", Label: "x", Lat: 1, Lng: 1},
		"empty label":  {Kind: "custom", Label: "  ", Lat: 1, Lng: 1},
		"long label":   {Kind: "custom", Label: string(long), Lat: 1, Lng: 1},
		"lat range":    {Kind: "custom", Label: "x", Lat: 91, Lng: 1},
		"lng range":    {Kind: "custom", Label: "x", Lat: 1, Lng: -181},
	}
	for name, p := range bad {
		if _, err := s.SavePlace(ctx, "tg:1", p); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: err = %v, want ErrInvalid", name, err)
		}
	}
	if got, _ := s.Places(ctx, "tg:1"); len(got) != 0 {
		t.Errorf("invalid places were stored: %+v", got)
	}
}

func TestPlaceLimitPerUser(t *testing.T) {
	s := open(t)
	for i := 0; i < MaxPlacesPerUser; i++ {
		if _, err := s.SavePlace(ctx, "tg:1", Place{Kind: "custom", Label: "p", Lat: 1, Lng: 1}); err != nil {
			t.Fatalf("place %d: %v", i, err)
		}
	}
	if _, err := s.SavePlace(ctx, "tg:1", Place{Kind: "custom", Label: "one too many", Lat: 1, Lng: 1}); !errors.Is(err, ErrLimit) {
		t.Errorf("err = %v, want ErrLimit", err)
	}
	// Other users are unaffected, and replacing home/work still works at the limit.
	if _, err := s.SavePlace(ctx, "tg:2", Place{Kind: "custom", Label: "ok", Lat: 1, Lng: 1}); err != nil {
		t.Errorf("another user hit the limit: %v", err)
	}
}

func TestDeleteUserRemovesEverything(t *testing.T) {
	s := open(t)
	s.SavePlace(ctx, "tg:1", Place{Kind: "home", Label: "Home", Lat: 1, Lng: 1})
	s.SavePlace(ctx, "tg:1", Place{Kind: "custom", Label: "A", Lat: 1, Lng: 1})
	s.SavePlace(ctx, "tg:2", Place{Kind: "custom", Label: "Other", Lat: 1, Lng: 1})

	if err := s.DeleteUser(ctx, "tg:1"); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.Places(ctx, "tg:1"); len(got) != 0 {
		t.Errorf("places survived account deletion: %+v", got)
	}
	if got, _ := s.Places(ctx, "tg:2"); len(got) != 1 {
		t.Errorf("deleting one user touched another: %+v", got)
	}
}

func TestDataSurvivesReopening(t *testing.T) {
	path := filepath.Join(t.TempDir(), "persist.db")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	s.SavePlace(ctx, "tg:1", Place{Kind: "home", Label: "Home", Lat: 47, Lng: 28})
	s.Close()

	s2, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s2.Close()
	if got, _ := s2.Places(ctx, "tg:1"); len(got) != 1 || got[0].Label != "Home" {
		t.Errorf("after reopening: %+v", got)
	}
}

func TestLanguageIsRememberedReplacedAndForgotten(t *testing.T) {
	s := open(t)

	if got, err := s.Language(ctx, "tg:1"); err != nil || got != "" {
		t.Fatalf("language of a new user = %q, %v; want none", got, err)
	}
	if err := s.SetLanguage(ctx, "tg:1", "ru"); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.Language(ctx, "tg:1"); got != "ru" {
		t.Errorf("language = %q, want ru", got)
	}
	if err := s.SetLanguage(ctx, "tg:1", "ro"); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.Language(ctx, "tg:1"); got != "ro" {
		t.Errorf("language after a change = %q, want ro", got)
	}
	// Another user is unaffected.
	if got, _ := s.Language(ctx, "tg:2"); got != "" {
		t.Errorf("another user's language = %q, want none", got)
	}

	// "auto" (or empty) forgets the choice.
	for _, auto := range []string{"auto", ""} {
		s.SetLanguage(ctx, "tg:1", "ru")
		if err := s.SetLanguage(ctx, "tg:1", auto); err != nil {
			t.Fatal(err)
		}
		if got, _ := s.Language(ctx, "tg:1"); got != "" {
			t.Errorf("language after %q = %q, want none", auto, got)
		}
	}

	if err := s.SetLanguage(ctx, "tg:1", "klingon"); !errors.Is(err, ErrInvalid) {
		t.Errorf("unknown language: err = %v, want ErrInvalid", err)
	}
}

func TestDeletingAUserForgetsTheirLanguage(t *testing.T) {
	s := open(t)
	s.SetLanguage(ctx, "tg:1", "ru")
	if err := s.DeleteUser(ctx, "tg:1"); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.Language(ctx, "tg:1"); got != "" {
		t.Errorf("language after the account was deleted = %q, want none", got)
	}
}

func TestUpdatePlaceChangesDetailsButNotKindOrOwner(t *testing.T) {
	s := open(t)
	gym, err := s.SavePlace(ctx, "tg:1", Place{Kind: "custom", Label: "Gym", Icon: "gym", Lat: 47.01, Lng: 28.84, Address: "Str. A 1"})
	if err != nil {
		t.Fatal(err)
	}

	moved := Place{ID: gym.ID, Kind: "custom", Label: " Pool ", Icon: "swim", Lat: 47.02, Lng: 28.85, Address: "Str. B 2"}
	got, err := s.UpdatePlace(ctx, "tg:1", moved)
	if err != nil {
		t.Fatal(err)
	}
	if got.Label != "Pool" || got.ID != gym.ID {
		t.Errorf("updated = %+v, want the cleaned-up label and the same id", got)
	}
	places, _ := s.Places(ctx, "tg:1")
	if len(places) != 1 || places[0].Label != "Pool" || places[0].Icon != "swim" || places[0].Lat != 47.02 || places[0].Address != "Str. B 2" {
		t.Errorf("stored = %+v, want the new details in place of the old (not a second place)", places)
	}

	// Someone else's place, and one that does not exist, look the same.
	if _, err := s.UpdatePlace(ctx, "tg:2", moved); !errors.Is(err, ErrNotFound) {
		t.Errorf("another user's place: err = %v, want ErrNotFound", err)
	}
	if _, err := s.UpdatePlace(ctx, "tg:1", Place{ID: "p_nope", Kind: "custom", Label: "X", Lat: 1, Lng: 1}); !errors.Is(err, ErrNotFound) {
		t.Errorf("missing place: err = %v, want ErrNotFound", err)
	}
	// A place cannot change what it is, and must stay valid.
	if _, err := s.UpdatePlace(ctx, "tg:1", Place{ID: gym.ID, Kind: "home", Label: "Home", Lat: 1, Lng: 1}); !errors.Is(err, ErrInvalid) {
		t.Errorf("changing the kind: err = %v, want ErrInvalid", err)
	}
	if _, err := s.UpdatePlace(ctx, "tg:1", Place{ID: gym.ID, Kind: "custom", Label: "  ", Lat: 1, Lng: 1}); !errors.Is(err, ErrInvalid) {
		t.Errorf("empty label: err = %v, want ErrInvalid", err)
	}
	if places, _ := s.Places(ctx, "tg:2"); len(places) != 0 {
		t.Errorf("tg:2 gained places: %+v", places)
	}
}

func TestUpdatingHomeKeepsItTheOnlyHome(t *testing.T) {
	s := open(t)
	home, _ := s.SavePlace(ctx, "tg:1", Place{Kind: "home", Label: "Home", Lat: 47.0, Lng: 28.8})
	if _, err := s.UpdatePlace(ctx, "tg:1", Place{ID: home.ID, Kind: "home", Label: "Home", Lat: 47.1, Lng: 28.9, Address: "New"}); err != nil {
		t.Fatal(err)
	}
	places, _ := s.Places(ctx, "tg:1")
	if len(places) != 1 || places[0].Lat != 47.1 {
		t.Errorf("places = %+v, want the one home, moved", places)
	}
}
