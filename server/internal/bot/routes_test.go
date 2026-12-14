package bot

import (
	"context"
	"net/url"
	"strings"
	"testing"

	"droommd/server/internal/transit"
)

var testRoutes = []transit.Route{
	{ID: "t10", Number: "10", Type: "trolleybus", Name: "Gara - Rîșcani"},
	{ID: "b5", Number: "5", Type: "bus", Name: "Centru - Botanica"},
	{ID: "t5", Number: "5", Type: "trolleybus", Name: "Aeroport - Centru"},
	{ID: "t5b", Number: "5", Type: "trolleybus", Name: "Aeroport - Centru (variant)"},
	{ID: "m7", Number: "7", Type: "minibus", Name: "Ciocana - Centru"},
}

func fromUser(id int64, text, lang string) update {
	u := msg(id, "private", text)
	u.Message.From.LanguageCode = lang
	return u
}

// buttons returns the (label, url) of every inline-keyboard button in a sent message.
func buttons(t *testing.T, c call) [][2]string {
	t.Helper()
	var out [][2]string
	markup, ok := c.body["reply_markup"].(map[string]any)
	if !ok {
		return nil
	}
	for _, row := range markup["inline_keyboard"].([]any) {
		for _, b := range row.([]any) {
			btn := b.(map[string]any)
			out = append(out, [2]string{btn["text"].(string), btn["web_app"].(map[string]any)["url"].(string)})
		}
	}
	return out
}

func routesOf(t *testing.T, raw string) string {
	t.Helper()
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	return u.Query().Get("routes")
}

func TestRouteNumberGetsAButtonThatOpensThatRoute(t *testing.T) {
	f, b := newFake(t)
	b.WithRoutes(func() []transit.Route { return testRoutes })

	if err := b.handle(context.Background(), fromUser(1, "10", "en")); err != nil {
		t.Fatal(err)
	}
	sent := f.called("sendMessage")
	if len(sent) != 1 {
		t.Fatalf("sent %d messages, want 1", len(sent))
	}
	if sent[0].body["text"] != "Gara - Rîșcani" {
		t.Errorf("text = %q, want the route's name", sent[0].body["text"])
	}
	got := buttons(t, sent[0])
	if len(got) != 1 || got[0][0] != "🚎 Trolleybus 10 on the map" {
		t.Fatalf("buttons = %v, want one \"Trolleybus 10 on the map\"", got)
	}
	if !strings.HasPrefix(got[0][1], appURL+"?") || routesOf(t, got[0][1]) != "t10" {
		t.Errorf("button url = %q, want the app with routes=t10", got[0][1])
	}
}

func TestNumberOnSeveralVehicleTypesOffersAChoice(t *testing.T) {
	f, b := newFake(t)
	b.WithRoutes(func() []transit.Route { return testRoutes })

	if err := b.handle(context.Background(), fromUser(1, "5", "ru")); err != nil {
		t.Fatal(err)
	}
	sent := f.called("sendMessage")
	got := buttons(t, sent[0])
	if len(got) != 2 {
		t.Fatalf("buttons = %v, want a choice of two", got)
	}
	// Trolleybus first, then bus; every route of a type is opened together.
	if got[0][0] != "🚎 Троллейбус 5 на карте" || routesOf(t, got[0][1]) != "t5,t5b" {
		t.Errorf("first choice = %v", got[0])
	}
	if got[1][0] != "🚌 Автобус 5 на карте" || routesOf(t, got[1][1]) != "b5" {
		t.Errorf("second choice = %v", got[1])
	}
	if !strings.Contains(sent[0].body["text"].(string), "Какой нужен") {
		t.Errorf("text = %q, want a question in Russian", sent[0].body["text"])
	}
}

func TestNumberSignsAndCaseAreIgnoredInTheLookup(t *testing.T) {
	for _, text := range []string{"№10", "10№", "#10", "№ 10", " 10 "} {
		f, b := newFake(t)
		b.WithRoutes(func() []transit.Route { return testRoutes })
		b.handle(context.Background(), fromUser(1, text, "ro"))
		sent := f.called("sendMessage")
		if len(sent) != 1 || len(buttons(t, sent[0])) != 1 || buttons(t, sent[0])[0][0] != "🚎 Troleibuz 10 pe hartă" {
			t.Errorf("%q: sent %+v, want the Romanian button for route 10", text, sent)
		}
	}
}

func TestUnknownNumbersAreAnsweredButChatIsNot(t *testing.T) {
	f, b := newFake(t)
	b.WithRoutes(func() []transit.Route { return testRoutes })
	ctx := context.Background()

	b.handle(ctx, fromUser(1, "999", "en"))
	sent := f.called("sendMessage")
	if len(sent) != 1 || sent[0].body["text"] != "There is no route 999. Try another number." {
		t.Fatalf("unknown number reply = %+v", sent)
	}

	// Words, sentences and non-private chats get nothing.
	for _, u := range []update{
		fromUser(2, "hello", "en"),
		fromUser(3, "ten past five", "en"),
		fromUser(4, "this is far too long to be a route", "en"),
		msg(5, "group", "10"),
	} {
		b.handle(ctx, u)
	}
	if n := len(f.called("sendMessage")); n != 1 {
		t.Errorf("sent %d messages, want just the one for the unknown number", n)
	}
}

func TestNumbersAreIgnoredWithoutRoutesAndWaitWhileTheyLoad(t *testing.T) {
	// Not configured: like before, no reply.
	f, b := newFake(t)
	b.handle(context.Background(), fromUser(1, "10", "en"))
	if n := len(f.called("sendMessage")); n != 0 {
		t.Errorf("sent %d messages without a route source", n)
	}

	// Configured but the feed is not loaded yet: say so instead of claiming there is no route.
	f, b = newFake(t)
	b.WithRoutes(func() []transit.Route { return nil })
	b.handle(context.Background(), fromUser(1, "10", "en"))
	sent := f.called("sendMessage")
	if len(sent) != 1 || !strings.Contains(sent[0].body["text"].(string), "still loading") {
		t.Errorf("reply while loading = %+v", sent)
	}
}

func TestMapURLKeepsAnExistingQuery(t *testing.T) {
	b := New(testToken, "https://app.example.com/?lang=ro")
	got := b.mapURL([]string{"a", "b"})
	u, err := url.Parse(got)
	if err != nil || u.Query().Get("lang") != "ro" || u.Query().Get("routes") != "a,b" {
		t.Errorf("mapURL = %q (%v), want lang=ro and routes=a,b", got, err)
	}
}

func TestTheAppLanguageBeatsTelegramsForTheReply(t *testing.T) {
	chosen := map[int64]string{7: "ru"}
	lookup := func(_ context.Context, id int64) string { return chosen[id] }
	send := func(id int64, telegramLanguage string) string {
		f, b := newFake(t)
		b.WithRoutes(func() []transit.Route { return testRoutes }).WithLanguages(lookup)
		u := fromUser(1, "10", telegramLanguage)
		u.Message.From.ID = id
		if err := b.handle(context.Background(), u); err != nil {
			t.Fatal(err)
		}
		sent := f.called("sendMessage")
		if len(sent) != 1 {
			t.Fatalf("sent %d messages, want 1", len(sent))
		}
		return buttons(t, sent[0])[0][0]
	}

	// Telegram says English, but the user picked Russian in the app.
	if got := send(7, "en"); got != "🚎 Троллейбус 10 на карте" {
		t.Errorf("with a choice in the app: %q, want the Russian button", got)
	}
	// No choice (automatic): Telegram's language is used.
	if got := send(8, "ro"); got != "🚎 Troleibuz 10 pe hartă" {
		t.Errorf("without a choice: %q, want the Romanian button from Telegram's language", got)
	}
	if got := send(8, ""); got != "🚎 Trolleybus 10 on the map" {
		t.Errorf("no language anywhere: %q, want English", got)
	}
}
