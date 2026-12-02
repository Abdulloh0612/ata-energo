package services

import (
	"context"
	"strings"
	"sync"

	"ata-energo/db/repositories"
	"ata-energo/pkg/wattseek"
	"ata-energo/types"
)

// WattSeekService — аккаунты облака WattSeek (MAXHUB) и каталог станций.
type WattSeekService struct {
	accounts repositories.VendorAccountRepository
	mu       sync.Mutex
	cache    map[int64]cachedWattSeek
}

type cachedWattSeek struct {
	fingerprint string
	client      *wattseek.Client
}

func NewWattSeekService(accounts repositories.VendorAccountRepository) *WattSeekService {
	return &WattSeekService{accounts: accounts, cache: map[int64]cachedWattSeek{}}
}

func (s *WattSeekService) Account(ctx context.Context, id int64) (*types.VendorAccount, *wattseek.Client, error) {
	a, err := s.accounts.GetByID(ctx, id)
	if err != nil {
		return nil, nil, err
	}
	if a == nil || a.Vendor != types.VendorWattSeek {
		return nil, nil, Detail(404, "Аккаунт WattSeek не найден")
	}
	fp := a.Username + "|" + a.PasswordMD5
	s.mu.Lock()
	defer s.mu.Unlock()
	cached, ok := s.cache[id]
	if !ok || cached.fingerprint != fp {
		cached = cachedWattSeek{fp, wattseek.New(a.Username, a.PasswordMD5)}
		s.cache[id] = cached
	}
	return a, cached.client, nil
}

// SaveAccount — пароль сразу превращается в MD5 (так его шлёт приложение), исходный не хранится.
func (s *WattSeekService) SaveAccount(ctx context.Context, id int64, w types.VendorAccountWrite) (*types.VendorAccount, error) {
	a := &types.VendorAccount{Vendor: types.VendorWattSeek, BaseURL: wattseek.BaseURL, Name: "WattSeek", IsActive: true}
	if id != 0 {
		var err error
		if a, _, err = s.Account(ctx, id); err != nil {
			return nil, err
		}
	}
	if w.Name != nil {
		a.Name = strings.TrimSpace(*w.Name)
	}
	if w.Username != nil && strings.TrimSpace(*w.Username) != "" {
		a.Username = strings.TrimSpace(*w.Username)
	}
	if w.Password != nil && *w.Password != "" {
		a.PasswordMD5 = wattseek.HashPassword(*w.Password)
	}
	if w.IsActive != nil {
		a.IsActive = *w.IsActive
	}
	errs := FieldErrors{}
	if a.Name == "" {
		errs["name"] = []string{"Укажите название аккаунта"}
	}
	if a.Username == "" {
		errs["username"] = []string{"Укажите логин WattSeek"}
	}
	if a.PasswordMD5 == "" {
		errs["password"] = []string{"Укажите пароль WattSeek"}
	}
	if len(errs) > 0 {
		return nil, errs
	}
	var err error
	if id == 0 {
		err = s.accounts.Create(ctx, a)
	} else {
		err = s.accounts.Update(ctx, a)
	}
	if err != nil {
		return nil, err
	}
	return s.accounts.GetByID(ctx, a.ID)
}

// TestAccount — вход и число станций.
func (s *WattSeekService) TestAccount(ctx context.Context, id int64) (int, error) {
	_, cl, err := s.Account(ctx, id)
	if err != nil {
		return 0, err
	}
	if err := cl.Login(ctx); err != nil {
		return 0, err
	}
	plants, err := cl.Plants(ctx)
	return len(plants), err
}

// FetchSites — станции каталога = станции WattSeek.
func (s *WattSeekService) FetchSites(ctx context.Context, id int64) ([]CatalogSite, error) {
	_, cl, err := s.Account(ctx, id)
	if err != nil {
		return nil, err
	}
	plants, err := cl.Plants(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]CatalogSite, 0, len(plants))
	for _, p := range plants {
		name := strings.TrimSpace(p.PlantName)
		if name == "" {
			name = "WattSeek " + p.PlantID
		}
		state := map[string]string{"NORMAL": "normal", "OFFLINE": "offline", "PARTIAL_OFFLINE": "warning"}[strings.ToUpper(p.PlantConnectState)]
		if state == "" {
			state = "unknown"
		}
		addr := p.Address
		if addr == "Unknown Address" {
			addr = ""
		}
		// «(WattSeek)» — чтобы не путать с одноимёнными объектами других облаков (AlaToo есть и в Deye)
		out = append(out, CatalogSite{ExternalID: p.PlantID, Name: name + " (WattSeek)", Address: addr, Timezone: "Asia/Bishkek", Status: state})
	}
	return out, nil
}
