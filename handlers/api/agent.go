package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"strconv"
	"strings"
	"time"

	"ata-energo/middleware"
	"ata-energo/pkg/deye"
	"ata-energo/services"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Голосовой/текстовый ассистент диспетчерской (Claude + инструменты).
//
// Ассистент только ЧИТАЕТ данные и ПРЕДЛАГАЕТ изменения. Сам ничего на инверторы не отправляет:
// предложения возвращаются в интерфейс карточками «Было → Станет», и команду отправляет человек
// кнопкой «Подтвердить» через обычный POST .../control/{command} (только admin, с журналом).
//
//	POST /crm/agent/chat  {history:[{role:"user"|"assistant", text}]} → {reply, proposals[]}

const agentModel = "claude-opus-5-5"

type agentTurn struct {
	Role string `json:"role"`
	Text string `json:"text"`
}

// agentProposal — одно предложенное изменение для подтверждения в интерфейсе.
type agentProposal struct {
	SiteID   string          `json:"site_id"`
	SiteName string          `json:"site_name"`
	DeviceID int64           `json:"device_id"`
	DeviceSn string          `json:"device_sn"`
	Command  string          `json:"command"`
	Params   json.RawMessage `json:"params"`
	Before   json.RawMessage `json:"before,omitempty"`
	Title    string          `json:"title"`
	Change   string          `json:"change"` // «было → станет» человеческим языком
}

const agentSystem = `Ты — ассистент диспетчера компании «Ата Энерго» (Кыргызстан, время Бишкека UTC+6). Диспетчер говорит с тобой голосом по-русски.
Ты видишь солнечные станции (инверторы Deye и ValueClouds) и можешь предлагать изменения настроек инверторов Deye.

Как работать:
- Сначала смотри данные инструментами (list_stations, get_station_settings), не выдумывай значения.
- Изменения ты НЕ применяешь сам. Ты вызываешь propose_grid_charge или propose_change — это создаёт карточку «Было → Станет», и диспетчер сам нажимает «Подтвердить». Никогда не говори, что настройка уже изменена; говори «подготовил, подтвердите».
- Предлагай минимальные изменения, нужные для просьбы. Не трогай токи заряда/разряда, ёмкость и пороги отключения, если об этом не просили прямо.
- Зарядка батареи от сети у Deye работает только если включён флаг «заряд от сети» (gridChargeAction) И в текущем интервале TOU отмечен заряд от сети с целевым SOC. Для просьб «заряди до N%» используй propose_grid_charge — он сам соберёт обе команды.
- Мощности в кВт: grid_kw > 0 — покупка из сети; battery_kw > 0 — заряд, < 0 — разряд.
- Станции ValueClouds и EMS-шлюз только для просмотра.
- Отвечай коротко: 1–3 предложения, без markdown и списков — ответ читается вслух. Числа пиши цифрами.`

func registerAgent(router fiber.Router, pool *pgxpool.Pool, dy *services.DeyeService, vc *services.ValueCloudsService) {
	// @Summary Ассистент диспетчерской: ответ и предложенные изменения настроек
	// @Tags CRM
	// @Security BearerAuth
	// @Param body body map[string]interface{} true "{history:[{role,text}]}"
	// @Success 200 {object} map[string]interface{}
	// @Router /crm/agent/chat [post]
	router.Post("/agent/chat", middleware.StaffOnly(), func(c *fiber.Ctx) error {
		if strings.TrimSpace(os.Getenv("ANTHROPIC_API_KEY")) == "" {
			return detail(c, fiber.StatusServiceUnavailable, "Ассистент не настроен: на сервере нет ключа ANTHROPIC_API_KEY.")
		}
		var in struct {
			History []agentTurn `json:"history"`
		}
		if err := json.Unmarshal(c.Body(), &in); err != nil || len(in.History) == 0 {
			return detail(c, fiber.StatusBadRequest, "Пустой запрос.")
		}
		if len(in.History) > 30 {
			in.History = in.History[len(in.History)-30:]
		}
		ctx, cancel := context.WithTimeout(c.UserContext(), 150*time.Second)
		defer cancel()
		a := &agentRun{pool: pool, dy: dy, vc: vc}
		reply, err := a.run(ctx, in.History)
		if err != nil {
			log.Printf("agent: %v", err)
			return detail(c, fiber.StatusBadGateway, "Ассистент не ответил, попробуйте ещё раз.")
		}
		if a.proposals == nil {
			a.proposals = []agentProposal{}
		}
		return c.JSON(fiber.Map{"reply": reply, "proposals": a.proposals})
	})
}

type agentRun struct {
	pool      *pgxpool.Pool
	dy        *services.DeyeService
	vc        *services.ValueCloudsService
	proposals []agentProposal
}

func agentTool(name, description string, props map[string]any, required ...string) anthropic.BetaToolUnionParam {
	t := anthropic.BetaToolParam{
		Name:        name,
		Description: anthropic.String(description),
		InputSchema: anthropic.BetaToolInputSchemaParam{Properties: props, Required: required},
	}
	return anthropic.BetaToolUnionParam{OfTool: &t}
}

var agentTools = []anthropic.BetaToolUnionParam{
	agentTool("list_stations", "Все станции с текущими мощностями (кВт) и SOC. site_id нужен для остальных инструментов.", map[string]any{}),
	agentTool("get_station_settings", "Настройки инверторов станции Deye: режим, приоритет, батарея, расписание TOU (текущий интервал помечен), флаг и ток заряда от сети. Чтение флагов с инвертора занимает до 30 с.",
		map[string]any{"site_id": map[string]any{"type": "string", "description": "например s469"}}, "site_id"),
	agentTool("propose_grid_charge", "Подготовить зарядку батареи от сети до целевого SOC (или остановку): включает флаг заряда от сети и ставит в ТЕКУЩЕМ интервале TOU заряд от сети с целевым SOC. Не применяет — создаёт карточку на подтверждение.",
		map[string]any{
			"site_id":    map[string]any{"type": "string"},
			"device_id":  map[string]any{"type": "integer", "description": "ID инвертора, если на станции их несколько"},
			"target_soc": map[string]any{"type": "integer", "minimum": 10, "maximum": 100},
			"stop":       map[string]any{"type": "boolean", "description": "true — выключить заряд от сети в текущем интервале"},
		}, "site_id"),
	agentTool("propose_change", "Подготовить одну произвольную команду инвертору Deye (карточка на подтверждение). command: work-mode {workMode}, energy-pattern {energyPattern: BATTERY_FIRST|LOAD_FIRST}, power {powerType: MAX_SELL_POWER|MAX_SOLAR_POWER|ZERO_EXPORT_POWER, value}, solar-sell {action: on|off}, battery-mode {batteryModeType: GRID_CHARGE|GEN_CHARGE, action}, battery-parameter {paramterType: MAX_CHARGE_CURRENT|MAX_DISCHARGE_CURRENT|GRID_CHARGE_AMPERE|BATT_LOW, value}, tou-switch {action}, tou {timeUseSettingItems: все 6 интервалов, time в формате HH:MM}.",
		map[string]any{
			"site_id":   map[string]any{"type": "string"},
			"device_id": map[string]any{"type": "integer"},
			"command":   map[string]any{"type": "string", "enum": []string{"work-mode", "energy-pattern", "power", "solar-sell", "battery-mode", "battery-parameter", "tou-switch", "tou"}},
			"params":    map[string]any{"type": "object"},
			"title":     map[string]any{"type": "string", "description": "коротко, например «Приоритет: сначала батарея»"},
			"change":    map[string]any{"type": "string", "description": "было → станет человеческим языком"},
		}, "site_id", "command", "params", "title", "change"),
}

func (a *agentRun) run(ctx context.Context, history []agentTurn) (string, error) {
	client := anthropic.NewClient()
	var messages []anthropic.BetaMessageParam
	for _, t := range history {
		text := strings.TrimSpace(t.Text)
		if text == "" {
			continue
		}
		if t.Role == "assistant" {
			messages = append(messages, anthropic.BetaMessageParam{OfAssistant: &anthropic.BetaAssistantMessageParam{
				Content: []anthropic.BetaContentBlockParamUnion{anthropic.NewBetaTextBlock(text)}}})
		} else {
			messages = append(messages, anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(text)))
		}
	}
	if len(messages) == 0 || messages[len(messages)-1].OfUser == nil {
		return "", errors.New("последняя реплика должна быть от пользователя")
	}
	now := time.Now().In(bishkek()).Format("02.01.2006 15:04")
	for step := 0; step < 10; step++ {
		resp, err := client.Beta.Messages.New(ctx, anthropic.BetaMessageNewParams{
			Model:        agentModel,
			MaxTokens:    16000,
			System:       []anthropic.BetaTextBlockParam{{Text: agentSystem, CacheControl: anthropic.NewBetaCacheControlEphemeralParam()}, {Text: "Сейчас " + now + " (Бишкек)."}},
			Tools:        agentTools,
			Messages:     messages,
			OutputConfig: anthropic.BetaOutputConfigParam{Effort: anthropic.BetaOutputConfigEffortLow},
			// при отказе классификатора запрос обслуживает запасная модель
			Fallbacks: anthropic.BetaFallbacksParamOfDefault(),
			Betas:     []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01},
		})
		if err != nil {
			return "", err
		}
		if resp.StopReason == anthropic.BetaStopReasonRefusal {
			return "Не могу выполнить эту просьбу.", nil
		}
		messages = append(messages, resp.ToParam())
		var text []string
		var results []anthropic.BetaContentBlockParamUnion
		for _, block := range resp.Content {
			switch b := block.AsAny().(type) {
			case anthropic.BetaTextBlock:
				text = append(text, b.Text)
			case anthropic.BetaToolUseBlock:
				out, terr := a.tool(ctx, b.Name, b.JSON.Input.Raw())
				if terr != nil {
					results = append(results, anthropic.NewBetaToolResultBlock(b.ID, terr.Error(), true))
				} else {
					results = append(results, anthropic.NewBetaToolResultBlock(b.ID, out, false))
				}
			}
		}
		if resp.StopReason != anthropic.BetaStopReasonToolUse {
			return strings.TrimSpace(strings.Join(text, " ")), nil
		}
		messages = append(messages, anthropic.NewBetaUserMessage(results...))
	}
	return "Слишком много шагов, уточните просьбу.", nil
}

func bishkek() *time.Location {
	if z, err := time.LoadLocation("Asia/Bishkek"); err == nil {
		return z
	}
	return time.FixedZone("UTC+6", 6*3600)
}

func (a *agentRun) tool(ctx context.Context, name, raw string) (string, error) {
	var in struct {
		SiteID    string          `json:"site_id"`
		DeviceID  int64           `json:"device_id"`
		TargetSOC int             `json:"target_soc"`
		Stop      bool            `json:"stop"`
		Command   string          `json:"command"`
		Params    json.RawMessage `json:"params"`
		Title     string          `json:"title"`
		Change    string          `json:"change"`
	}
	if raw != "" {
		if err := json.Unmarshal([]byte(raw), &in); err != nil {
			return "", fmt.Errorf("некорректные параметры: %v", err)
		}
	}
	switch name {
	case "list_stations":
		return a.listStations(ctx)
	case "get_station_settings":
		return a.stationSettings(ctx, in.SiteID)
	case "propose_grid_charge":
		return a.proposeGridCharge(ctx, in.SiteID, in.DeviceID, in.TargetSOC, in.Stop)
	case "propose_change":
		return a.proposeChange(ctx, in.SiteID, in.DeviceID, in.Command, in.Params, in.Title, in.Change)
	}
	return "", fmt.Errorf("нет инструмента %s", name)
}

func jsonString(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func kw(w *float64) any {
	if w == nil {
		return nil
	}
	return float64(int(*w/100)) / 10
}

func (a *agentRun) listStations(ctx context.Context) (string, error) {
	items, err := collectSitesLive(ctx, a.pool, a.dy, a.vc)
	if err != nil {
		return "", err
	}
	names := map[string][2]string{}
	rows, err := a.pool.Query(ctx, `SELECT 's'||id::text,name,provider_code FROM provider_sites WHERE NOT archived`)
	if err == nil {
		for rows.Next() {
			var id, n, p string
			if rows.Scan(&id, &n, &p) == nil {
				names[id] = [2]string{n, p}
			}
		}
		rows.Close()
	}
	out := []map[string]any{}
	for _, it := range items {
		meta := names[it.ID]
		out = append(out, map[string]any{"site_id": it.ID, "name": meta[0], "provider": meta[1], "controllable": meta[1] == "deye",
			"pv_kw": kw(it.PVW), "load_kw": kw(it.LoadW), "grid_kw": kw(it.GridW), "battery_kw": kw(it.BatteryW), "soc": it.SOC,
			"updated_at": it.UpdatedAt, "error": it.Error})
	}
	return jsonString(out), nil
}

// agentDeye — клиент Deye, станция и её инверторы по site_id (sNNN).
func (a *agentRun) agentDeye(ctx context.Context, siteID string) (*deye.Client, string, []deye.DeviceListItem, error) {
	id, err := strconv.ParseInt(strings.TrimPrefix(siteID, "s"), 10, 64)
	if err != nil || !strings.HasPrefix(siteID, "s") {
		return nil, "", nil, errors.New("неизвестный site_id")
	}
	var account int64
	var external, name string
	err = a.pool.QueryRow(ctx, `SELECT s.credential_id,s.external_id,s.name FROM provider_sites s
		JOIN vendor_accounts a ON a.id=s.credential_id JOIN providers p ON p.code=s.provider_code
		WHERE s.id=$1 AND s.provider_code='deye' AND NOT s.archived AND a.is_active AND p.enabled`, id).Scan(&account, &external, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, "", nil, errors.New("это не станция Deye — управлять ей нельзя")
	}
	if err != nil {
		return nil, "", nil, err
	}
	stationID, err := strconv.ParseInt(external, 10, 64)
	if err != nil {
		return nil, "", nil, errors.New("некорректный номер станции")
	}
	_, client, err := a.dy.Account(ctx, account)
	if err != nil {
		return nil, "", nil, err
	}
	list, err := client.StationDevices(ctx, deye.StationDeviceRequest{StationIDs: []int64{stationID}, Page: 1, Size: 200})
	if err != nil {
		return nil, "", nil, err
	}
	var inv []deye.DeviceListItem
	for _, d := range list.DeviceListItems {
		if d.DeviceType == "INVERTER" {
			inv = append(inv, d)
		}
	}
	if len(inv) == 0 {
		return nil, "", nil, errors.New("у станции нет инверторов в Deye Cloud")
	}
	return client, name, inv, nil
}

func pickInverter(inv []deye.DeviceListItem, deviceID int64) (deye.DeviceListItem, error) {
	if deviceID == 0 {
		if len(inv) > 1 {
			return inv[0], errors.New("на станции несколько инверторов — укажите device_id")
		}
		return inv[0], nil
	}
	for _, d := range inv {
		if d.DeviceID == deviceID {
			return d, nil
		}
	}
	return inv[0], errors.New("нет такого инвертора на станции")
}

// agentCurrentSlot — индекс интервала TOU, действующего сейчас (по Бишкеку).
func agentCurrentSlot(items []deye.TimeUseItem) int {
	now := time.Now().In(bishkek())
	m := now.Hour()*60 + now.Minute()
	minutes := func(t string) int {
		t = strings.ReplaceAll(t, ":", "")
		if len(t) != 4 {
			return -1
		}
		h, _ := strconv.Atoi(t[:2])
		mm, _ := strconv.Atoi(t[2:])
		return h*60 + mm
	}
	idx, best, last, lastT := -1, -1, 0, -1
	for i, it := range items {
		t := minutes(it.Time)
		if t <= m && t > best {
			best, idx = t, i
		}
		if t > lastT {
			lastT, last = t, i
		}
	}
	if idx < 0 {
		return last
	}
	return idx
}

func hhmm(t string) string {
	if len(t) == 4 && !strings.Contains(t, ":") {
		return t[:2] + ":" + t[2:]
	}
	return t
}

func (a *agentRun) stationSettings(ctx context.Context, siteID string) (string, error) {
	client, name, inv, err := a.agentDeye(ctx, siteID)
	if err != nil {
		return "", err
	}
	out := []map[string]any{}
	for _, d := range inv {
		item := map[string]any{"device_id": d.DeviceID, "device_sn": d.DeviceSn}
		if r, err := client.ConfigSystem(ctx, d.DeviceSn); err == nil {
			item["system"] = r
		}
		if r, err := client.ConfigBattery(ctx, d.DeviceSn); err == nil {
			item["battery"] = r
		}
		if r, err := client.ConfigTOU(ctx, d.DeviceSn); err == nil {
			item["tou"] = r
			item["current_tou_slot"] = agentCurrentSlot(r.TimeUseSettingItems)
		} else {
			item["tou_error"] = "Deye не отдал TOU (инвертор может быть не в сети)"
		}
		// флаг и ток заряда от сети есть только в чтении с инвертора (dynamicControl/read)
		if order, err := client.DynamicControlRead(ctx, d.DeviceSn); err == nil && order.OrderID != 0 {
			for i := 0; i < 6; i++ {
				time.Sleep(5 * time.Second)
				if r, err := client.DynamicControlReadResult(ctx, order.OrderID); err == nil && r.GridChargeAction != "" {
					item["grid_charge_flag"] = r.GridChargeAction
					item["grid_charge_ampere"] = r.GridChargeAmpere
					break
				}
			}
		}
		out = append(out, item)
	}
	return jsonString(map[string]any{"site_id": siteID, "name": name, "inverters": out}), nil
}

func (a *agentRun) proposeGridCharge(ctx context.Context, siteID string, deviceID int64, target int, stop bool) (string, error) {
	client, name, inv, err := a.agentDeye(ctx, siteID)
	if err != nil {
		return "", err
	}
	d, err := pickInverter(inv, deviceID)
	if err != nil {
		return "", err
	}
	if !stop && (target < 10 || target > 100) {
		return "", errors.New("target_soc должен быть от 10 до 100")
	}
	tou, err := client.ConfigTOU(ctx, d.DeviceSn)
	if err != nil || len(tou.TimeUseSettingItems) == 0 {
		return "", errors.New("Deye не отдал расписание TOU — инвертор не в сети?")
	}
	if tou.TouAction != "on" {
		return "", errors.New("расписание TOU выключено — сначала предложи его включить (tou-switch on) или зарядку не сделать")
	}
	items := tou.TimeUseSettingItems
	i := agentCurrentSlot(items)
	before, _ := json.Marshal(items)
	next := make([]deye.TimeUseItem, len(items))
	copy(next, items)
	for k := range next {
		next[k].Time = hhmm(next[k].Time)
	}
	slot := next[i]
	old := fmt.Sprintf("интервал с %s: SOC %s%%, заряд от сети %s", slot.Time, intOrDash(slot.SOC), yesNo(slot.EnableGridCharge))
	if stop {
		slot.EnableGridCharge = false
	} else {
		t := target
		slot.SOC = &t
		slot.EnableGridCharge = true
	}
	next[i] = slot
	params, _ := json.Marshal(map[string]any{"timeUseSettingItems": next, "quick": map[bool]string{true: "stop", false: "start"}[stop], "slot": i})
	if !stop {
		p, _ := json.Marshal(map[string]any{"batteryModeType": "GRID_CHARGE", "action": "on"})
		a.proposals = append(a.proposals, agentProposal{SiteID: siteID, SiteName: name, DeviceID: d.DeviceID, DeviceSn: d.DeviceSn,
			Command: "battery-mode", Params: p, Before: json.RawMessage(`{"value":"—"}`),
			Title: "Заряд от сети: включить флаг", Change: "флаг «заряд от сети» на инверторе → включён (если уже включён, ничего не изменится)"})
	}
	a.proposals = append(a.proposals, agentProposal{SiteID: siteID, SiteName: name, DeviceID: d.DeviceID, DeviceSn: d.DeviceSn,
		Command: "tou", Params: params, Before: before,
		Title: map[bool]string{true: "Остановить заряд от сети", false: fmt.Sprintf("Зарядить от сети до %d%%", target)}[stop],
		Change: old + " → " + fmt.Sprintf("SOC %s%%, заряд от сети %s", intOrDash(slot.SOC), yesNo(slot.EnableGridCharge))})
	return fmt.Sprintf("Подготовлено карточек: %d (станция %s). Ждут подтверждения диспетчера.", len(a.proposals), name), nil
}

func intOrDash(p *int) string {
	if p == nil {
		return "—"
	}
	return strconv.Itoa(*p)
}

func yesNo(b bool) string {
	if b {
		return "да"
	}
	return "нет"
}

func (a *agentRun) proposeChange(ctx context.Context, siteID string, deviceID int64, command string, params json.RawMessage, title, change string) (string, error) {
	if _, ok := DeyeCommands[command]; !ok || command == "dynamic" {
		return "", errors.New("эту команду предлагать нельзя")
	}
	var obj map[string]any
	if err := json.Unmarshal(params, &obj); err != nil || len(obj) == 0 {
		return "", errors.New("params должен быть непустым объектом")
	}
	if command == "tou" {
		items, _ := obj["timeUseSettingItems"].([]any)
		if len(items) != 6 {
			return "", errors.New("для tou нужны все 6 интервалов")
		}
	}
	_, name, inv, err := a.agentDeye(ctx, siteID)
	if err != nil {
		return "", err
	}
	d, err := pickInverter(inv, deviceID)
	if err != nil {
		return "", err
	}
	a.proposals = append(a.proposals, agentProposal{SiteID: siteID, SiteName: name, DeviceID: d.DeviceID, DeviceSn: d.DeviceSn,
		Command: command, Params: params, Before: json.RawMessage(jsonString(map[string]string{"value": change})), Title: title, Change: change})
	return "Карточка подготовлена, ждёт подтверждения диспетчера.", nil
}
