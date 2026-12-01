package services

import (
	"context"
	"strconv"
	"strings"
	"sync"

	"ata-energo/db/repositories"
	"ata-energo/pkg/isolar"
	"ata-energo/types"
)

// ISolarService — аккаунты облака i.Solar (www.tumcapp.com) и каталог станций (группы приложения).
type ISolarService struct {
	accounts repositories.VendorAccountRepository
	mu       sync.Mutex
	cache    map[int64]cachedISolar
}

type cachedISolar struct {
	fingerprint string
	client      *isolar.Client
}

func NewISolarService(accounts repositories.VendorAccountRepository) *ISolarService {
	return &ISolarService{accounts: accounts, cache: map[int64]cachedISolar{}}
}

// Account — аккаунт и клиент (кешируется, пока логин/пароль не менялись).
func (s *ISolarService) Account(ctx context.Context, id int64) (*types.VendorAccount, *isolar.Client, error) {
	a, err := s.accounts.GetByID(ctx, id)
	if err != nil {
		return nil, nil, err
	}
	if a == nil || a.Vendor != types.VendorISolar {
		return nil, nil, Detail(404, "Аккаунт i.Solar не найден")
	}
	fp := a.Username + "|" + a.PasswordMD5
	s.mu.Lock()
	defer s.mu.Unlock()
	cached, ok := s.cache[id]
	if !ok || cached.fingerprint != fp {
		cached = cachedISolar{fp, isolar.New(a.Username, a.PasswordMD5)}
		s.cache[id] = cached
	}
	return a, cached.client, nil
}

// SaveAccount — создать/изменить аккаунт. Пароль сразу превращается в MD5 (так его шлёт приложение),
// исходный пароль нигде не хранится.
func (s *ISolarService) SaveAccount(ctx context.Context, id int64, w types.VendorAccountWrite) (*types.VendorAccount, error) {
	a := &types.VendorAccount{Vendor: types.VendorISolar, BaseURL: isolar.BaseURL, Name: "i.Solar", IsActive: true}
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
		a.PasswordMD5 = isolar.HashPassword(*w.Password)
	}
	if w.IsActive != nil {
		a.IsActive = *w.IsActive
	}
	errs := FieldErrors{}
	if a.Name == "" {
		errs["name"] = []string{"Укажите название аккаунта"}
	}
	if a.Username == "" {
		errs["username"] = []string{"Укажите логин i.Solar"}
	}
	if a.PasswordMD5 == "" {
		errs["password"] = []string{"Укажите пароль i.Solar"}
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

// TestAccount — вход и список инверторов (проверка, что облако принимает запросы без подписи vrt).
func (s *ISolarService) TestAccount(ctx context.Context, id int64) (int, error) {
	_, cl, err := s.Account(ctx, id)
	if err != nil {
		return 0, err
	}
	if err := cl.Login(ctx); err != nil {
		return 0, err
	}
	devices, err := cl.Devices(ctx)
	return len(devices), err
}

// FetchSites — станции каталога = группы приложения i.Solar.
func (s *ISolarService) FetchSites(ctx context.Context, id int64) ([]CatalogSite, error) {
	_, cl, err := s.Account(ctx, id)
	if err != nil {
		return nil, err
	}
	groups, err := cl.Groups(ctx)
	if err != nil {
		return nil, err
	}
	online := map[int64]int{}
	total := map[int64]int{}
	if devices, err := cl.Devices(ctx); err == nil {
		for _, d := range devices {
			total[d.GroupID]++
			if d.OnlineStatus == 1 {
				online[d.GroupID]++
			}
		}
	}
	out := make([]CatalogSite, 0, len(groups))
	for _, g := range groups {
		name := strings.TrimSpace(g.GroupName)
		if name == "" {
			name = "i.Solar " + strconv.FormatInt(g.ID, 10)
		}
		state := "unknown"
		switch {
		case total[g.ID] == 0 && len(g.List) == 0:
			state = "empty"
		case online[g.ID] == 0 && total[g.ID] > 0:
			state = "offline"
		case online[g.ID] < total[g.ID]:
			state = "warning"
		case online[g.ID] > 0:
			state = "normal"
		}
		// «(i.Solar)» в названии — чтобы не путать с одноимёнными объектами других облаков
		out = append(out, CatalogSite{ExternalID: strconv.FormatInt(g.ID, 10), Name: name + " (i.Solar)", Timezone: "Asia/Bishkek", Status: state})
	}
	return out, nil
}

// GroupDevices — серийники инверторов станции.
func (s *ISolarService) GroupDevices(ctx context.Context, accountID int64, external string) (*isolar.Client, []string, error) {
	_, cl, err := s.Account(ctx, accountID)
	if err != nil {
		return nil, nil, err
	}
	groups, err := cl.Groups(ctx)
	if err != nil {
		return nil, nil, err
	}
	for _, g := range groups {
		if strconv.FormatInt(g.ID, 10) == external {
			var sns []string
			for _, d := range g.List {
				sns = append(sns, d.DeviceSn)
			}
			return cl, sns, nil
		}
	}
	return cl, nil, Detail(404, "Станция i.Solar не найдена")
}
