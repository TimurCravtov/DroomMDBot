package httpapi

import (
	"net/http"
	"testing"
)

func TestSetLanguageNeedsAUserAndAKnownLanguage(t *testing.T) {
	h := testServer(t)

	if rec := call(h, "PUT", "/api/me/language", "", `{"language":"ru"}`); rec.Code != http.StatusUnauthorized {
		t.Errorf("without credentials: status %d, want 401", rec.Code)
	}
	for _, body := range []string{`{"language":"ru"}`, `{"language":"ro"}`, `{"language":"auto"}`, `{"language":""}`} {
		if rec := call(h, "PUT", "/api/me/language", alice, body); rec.Code != http.StatusNoContent {
			t.Errorf("PUT %s: status %d, want 204: %s", body, rec.Code, rec.Body)
		}
	}
	for _, body := range []string{`{"language":"klingon"}`, `not json`, ``} {
		if rec := call(h, "PUT", "/api/me/language", alice, body); rec.Code != http.StatusBadRequest {
			t.Errorf("PUT %q: status %d, want 400", body, rec.Code)
		}
	}
}
