package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

// Languages are the interface languages a user can choose; the bot answers in the same one.
var Languages = []string{"en", "ro", "ru"}

// SetLanguage remembers the language a user picked in the app. An empty language, or "auto",
// forgets the choice, so the bot goes back to the language Telegram reports.
func (s *Store) SetLanguage(ctx context.Context, userID, language string) error {
	if language == "" || language == "auto" {
		_, err := s.db.ExecContext(ctx, `DELETE FROM user_language WHERE user_id = ?`, userID)
		return err
	}
	known := false
	for _, l := range Languages {
		known = known || l == language
	}
	if !known {
		return fmt.Errorf("%w: language must be one of %v", ErrInvalid, Languages)
	}
	if err := s.Touch(ctx, userID); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO user_language (user_id, language) VALUES (?, ?)
		ON CONFLICT(user_id) DO UPDATE SET language = excluded.language`,
		userID, language)
	return err
}

// Language returns the language a user picked, or "" if they have not picked one.
func (s *Store) Language(ctx context.Context, userID string) (string, error) {
	var language string
	err := s.db.QueryRowContext(ctx, `SELECT language FROM user_language WHERE user_id = ?`, userID).Scan(&language)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return language, err
}
