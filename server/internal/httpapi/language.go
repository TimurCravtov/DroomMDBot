package httpapi

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"

	"droommd/server/internal/store"
)

// setLanguage records the language the user picked in the app, so the Telegram bot answers
// in it. "auto" (or empty) goes back to the language Telegram reports.
func (s *Server) setLanguage(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Language string `json:"language"`
	}
	body := http.MaxBytesReader(w, r.Body, 1<<10)
	if err := json.NewDecoder(body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, `request body must be {"language": "en" | "ro" | "ru" | "auto"}`)
		return
	}
	err := s.store.SetLanguage(r.Context(), userID(r), in.Language)
	switch {
	case errors.Is(err, store.ErrInvalid):
		writeError(w, http.StatusBadRequest, err.Error())
	case err != nil:
		log.Printf("storage: saving language of %s: %v", userID(r), err)
		writeError(w, http.StatusInternalServerError, "storage error")
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}
