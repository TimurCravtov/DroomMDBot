package bot

import (
	"context"
	"fmt"
	"net/url"
	"regexp"
	"sort"
	"strings"

	"droommd/server/internal/transit"
)

// numberText matches a message that is just a route number, optionally marked with a number
// sign: "10", "№24", "5#", "22A". Anything with spaces is ordinary chat, not a lookup.
var numberText = regexp.MustCompile(`^[№#]?\s*([0-9A-Za-zА-Яа-я]{1,6})\s*[№#]?$`)

// vehicleOrder is the order the choices are offered in; other types follow.
var vehicleOrder = []string{"trolleybus", "bus", "minibus"}

var vehicleEmoji = map[string]string{"trolleybus": "🚎", "bus": "🚌", "minibus": "🚐"}

// words holds what the route replies say, in the languages the app is available in.
type words struct {
	vehicle               map[string]string // the kind of vehicle, as a noun
	onMap                 string            // ends the button: "Trolleybus 10 on the map"
	choose, none, loading string            // %s is the route number
}

var languages = map[string]words{
	"en": {
		vehicle: map[string]string{"trolleybus": "Trolleybus", "bus": "Bus", "minibus": "Minibus"},
		onMap:   "on the map",
		choose:  "Route %s runs as more than one kind of vehicle. Which one?",
		none:    "There is no route %s. Try another number.",
		loading: "The route list is still loading, try again in a minute.",
	},
	"ro": {
		vehicle: map[string]string{"trolleybus": "Troleibuz", "bus": "Autobuz", "minibus": "Microbuz"},
		onMap:   "pe hartă",
		choose:  "Ruta %s există în mai multe tipuri de transport. Care anume?",
		none:    "Nu există ruta %s. Încearcă alt număr.",
		loading: "Lista de rute se încarcă încă, mai încearcă peste un minut.",
	},
	"ru": {
		vehicle: map[string]string{"trolleybus": "Троллейбус", "bus": "Автобус", "minibus": "Маршрутка"},
		onMap:   "на карте",
		choose:  "Маршрут %s есть в нескольких видах транспорта. Какой нужен?",
		none:    "Маршрута %s нет. Попробуйте другой номер.",
		loading: "Список маршрутов ещё загружается, попробуйте через минуту.",
	},
}

// wordsFor picks the reply language from the sender's Telegram language code ("ru", "ro-MD");
// anything else gets English.
func wordsFor(code string) words {
	lang, _, _ := strings.Cut(strings.ToLower(code), "-")
	if w, ok := languages[lang]; ok {
		return w
	}
	return languages["en"]
}

// languageOf is the language to answer a message in: the one the sender picked in the app if
// they did, else the language Telegram reports for them.
func (b *Bot) languageOf(ctx context.Context, m *message) string {
	if b.language != nil {
		if chosen := b.language(ctx, m.From.ID); chosen != "" {
			return chosen
		}
	}
	return m.From.LanguageCode
}

// routeNumber returns the route number a message asks for, or "" if it is not a number lookup.
func routeNumber(text string) string {
	m := numberText.FindStringSubmatch(strings.TrimSpace(text))
	if m == nil {
		return ""
	}
	return m[1]
}

// kind is one way a route number runs: all the routes of one vehicle type that carry it.
type kind struct {
	vehicle string
	name    string // the first route's name, for the reply text
	ids     []string
}

// kindsOf groups the routes with this number by vehicle type, in vehicleOrder.
func kindsOf(routes []transit.Route, number string) []kind {
	var kinds []kind
	for _, r := range routes {
		if !strings.EqualFold(r.Number, number) {
			continue
		}
		i := 0
		for i < len(kinds) && kinds[i].vehicle != r.Type {
			i++
		}
		if i == len(kinds) {
			kinds = append(kinds, kind{vehicle: r.Type, name: r.Name})
		}
		kinds[i].ids = append(kinds[i].ids, r.ID)
	}
	rank := func(vehicle string) int {
		for i, v := range vehicleOrder {
			if v == vehicle {
				return i
			}
		}
		return len(vehicleOrder)
	}
	sort.SliceStable(kinds, func(i, j int) bool { return rank(kinds[i].vehicle) < rank(kinds[j].vehicle) })
	return kinds
}

// mapURL is the app's address with these routes already selected (see the client's ?routes=).
func (b *Bot) mapURL(routeIDs []string) string {
	u, err := url.Parse(b.appURL)
	if err != nil {
		return b.appURL
	}
	q := u.Query()
	q.Set("routes", strings.Join(routeIDs, ","))
	u.RawQuery = q.Encode()
	return u.String()
}

// answerRouteNumber replies to a message that is a route number: a button that opens the app
// on that route, or, when the number belongs to several kinds of vehicle, one button each.
// Messages that are not numbers, or the bot not knowing any routes, get no reply.
func (b *Bot) answerRouteNumber(ctx context.Context, m *message) error {
	number := routeNumber(m.Text)
	if number == "" || b.routes == nil {
		return nil
	}
	w := wordsFor(b.languageOf(ctx, m))

	routes := b.routes()
	if len(routes) == 0 {
		return b.sendText(ctx, m.Chat.ID, w.loading, nil)
	}
	kinds := kindsOf(routes, number)
	if len(kinds) == 0 {
		// A word that merely looks like a number ("hello") is chat; only digits are a lookup.
		if !strings.ContainsAny(number, "0123456789") {
			return nil
		}
		return b.sendText(ctx, m.Chat.ID, fmt.Sprintf(w.none, number), nil)
	}

	label := func(k kind) string {
		emoji := vehicleEmoji[k.vehicle]
		if emoji == "" {
			emoji = "🚏"
		}
		noun := w.vehicle[k.vehicle]
		if noun == "" {
			noun = k.vehicle
		}
		return fmt.Sprintf("%s %s %s %s", emoji, noun, number, w.onMap)
	}

	rows := make([][]map[string]any, 0, len(kinds))
	for _, k := range kinds {
		rows = append(rows, []map[string]any{
			{"text": label(k), "web_app": map[string]string{"url": b.mapURL(k.ids)}},
		})
	}
	text := kinds[0].name
	if len(kinds) > 1 {
		text = fmt.Sprintf(w.choose, number)
	}
	return b.sendText(ctx, m.Chat.ID, text, rows)
}

// sendText sends a message, with an inline keyboard when rows is not nil.
func (b *Bot) sendText(ctx context.Context, chatID int64, text string, rows [][]map[string]any) error {
	params := map[string]any{"chat_id": chatID, "text": text}
	if rows != nil {
		params["reply_markup"] = map[string]any{"inline_keyboard": rows}
	}
	_, err := b.call(ctx, "sendMessage", params)
	return err
}
