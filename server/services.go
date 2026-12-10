package server

import (
	"ata-energo/db/repositories"
	"ata-energo/pkg/credentialbox"
	"ata-energo/services"
	"context"
	"os"
	"time"
)

// Services aggregates all repositories and application services used by the HTTP server.
type Services struct {
	Essentials

	// Repositories accessed directly by handlers
	UserRepo   repositories.UserRepository
	ClientRepo repositories.ClientRepository
	ModemRepo  repositories.ModemRepository
	DeviceRepo repositories.DeviceRepository
	AlertRepo  repositories.AlertRepository
	VendorRepo repositories.VendorAccountRepository

	// Application services
	Auth        *services.AuthService
	Telegram    *services.Telegram
	Users       *services.UserService
	Clients     *services.ClientService
	Modems      *services.ModemService
	Devices     *services.DeviceService
	Telemetry   *services.TelemetryService
	Discovery   *services.DiscoveryService
	Deye        *services.DeyeService
	ValueClouds *services.ValueCloudsService
	ISolar      *services.ISolarService
	WattSeek    *services.WattSeekService
	Background  *services.BackgroundService
	Collector   *services.VendorCollector
	Catalog     *services.ProviderCatalog
	MQTT        *services.MQTTWorker
	EMS         *services.EMSService
	Chat        *services.ChatService
	Archive     *services.EnergyArchive
}

func NewServices(e Essentials) (Services, error) {
	userRepo := repositories.NewUserRepo(e.Pool)
	clientRepo := repositories.NewClientRepo(e.Pool)
	modemRepo := repositories.NewModemRepo(e.Pool)
	deviceRepo := repositories.NewDeviceRepo(e.Pool)
	telemetryRepo := repositories.NewTelemetryRepo(e.Pool)
	alertRepo := repositories.NewAlertRepo(e.Pool)
	agentRepo := repositories.NewAgentRepo(e.Pool)
	taskRepo := repositories.NewAgentTaskRepo(e.Pool)
	foundRepo := repositories.NewFoundDeviceRepo(e.Pool)
	version := os.Getenv("PROVIDER_KEY_VERSION")
	if version == "" {
		version = "1"
	}
	box, err := credentialbox.New(version, os.Getenv("PROVIDER_MASTER_KEY"), os.Getenv("PROVIDER_PREVIOUS_KEY_VERSION"), os.Getenv("PROVIDER_PREVIOUS_MASTER_KEY"))
	if err != nil {
		return Services{}, err
	}
	vendorRepo := repositories.NewVendorAccountRepo(e.Pool, box)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := vendorRepo.Prepare(ctx); err != nil {
		return Services{}, err
	}

	offline := EnvSeconds(e.Vars[DeviceOfflineTimeoutVar], 30)
	cloudOffline := EnvSeconds(e.Vars[DeyeOfflineTimeoutVar], 600)

	modemSvc := services.NewModemService(modemRepo, deviceRepo)
	telemetrySvc := services.NewTelemetryService(modemRepo, deviceRepo, telemetryRepo, alertRepo, modemSvc,
		e.Hub, e.Logger, offline, cloudOffline)
	authSvc := services.NewAuthService(userRepo, clientRepo, e.JWTMgr)
	telegramSvc, err := services.NewTelegram(e.Pool, authSvc, os.Getenv("BOT_TOKEN"), os.Getenv("TELEGRAM_BOT_USERNAME"), os.Getenv("TELEGRAM_APP_URL"))
	if err != nil {
		return Services{}, err
	}
	userSvc := services.NewUserService(userRepo, func(ctx context.Context, role string) (bool, error) {
		var exists bool
		err := e.Pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM crm_roles WHERE code=$1)`, role).Scan(&exists)
		return exists, err
	})
	clientSvc := services.NewClientService(clientRepo, userRepo, modemRepo, deviceRepo, modemSvc)
	deviceSvc := services.NewDeviceService(deviceRepo, clientRepo, modemRepo, telemetryRepo)
	discoverySvc := services.NewDiscoveryService(agentRepo, taskRepo, foundRepo, modemRepo, modemSvc, telemetrySvc)
	deyeSvc := services.NewDeyeService(vendorRepo, modemRepo, clientRepo, modemSvc, e.Logger)

	valueCloudsSvc := services.NewValueCloudsService(vendorRepo, modemRepo, clientRepo, modemSvc)

	// Драйверы облаков производителей (как в solar-aggregator): сейчас Deye Cloud
	registry := services.NewVendorRegistry()
	catalogAdapters := map[string]services.SiteCatalogAdapter{}
	// i.Solar (www.tumcapp.com): аккаунт подключается в «Интеграциях», отдельного флага в .env нет
	iSolarSvc := services.NewISolarService(vendorRepo)
	catalogAdapters["isolar"] = iSolarSvc
	// WattSeek (MAXHUB): тоже подключается в «Интеграциях»
	wattSeekSvc := services.NewWattSeekService(vendorRepo)
	catalogAdapters["wattseek"] = wattSeekSvc
	if EnvBool(e.Vars[ValueCloudsEnabledVar]) {
		registry.Register(valueCloudsSvc)
		catalogAdapters["valueclouds"] = valueCloudsSvc
	}
	if EnvBool(e.Vars[DeyeEnabledVar]) {
		registry.Register(deyeSvc)
		catalogAdapters["deye"] = deyeSvc
	}
	collector := services.NewVendorCollector(registry, modemRepo, telemetrySvc, e.Logger,
		EnvSeconds(e.Vars[DeyePollIntervalVar], 180))

	background := services.NewBackgroundService(telemetrySvc, modemRepo, e.Logger,
		EnvBool(e.Vars[DemoModeVar]), EnvSeconds(e.Vars[DemoIntervalVar], 2))

	// Сайт мониторинга клиентов: чат с поддержкой и архив энергии WattSeek / i.Solar
	chatSvc := services.NewChatService(e.Pool, e.Hub)
	if telegramSvc != nil {
		telegramSvc.ChatReply = chatSvc.ReplyFromTelegram
	}
	archive := services.NewEnergyArchive(e.Pool, wattSeekSvc, iSolarSvc, e.Logger)

	var mqttWorker *services.MQTTWorker
	if EnvBool(e.Vars[MQTTEnabledVar]) {
		mqttWorker = services.NewMQTTWorker(services.MQTTConfig{
			Host: e.Vars[MQTTHostVar], Port: e.Vars[MQTTPortVar], Username: e.Vars[MQTTUsernameVar],
			Password: e.Vars[MQTTPasswordVar], Topic: e.Vars[MQTTTopicVar],
		}, telemetrySvc, e.Logger)
	}

	return Services{
		Essentials:  e,
		UserRepo:    userRepo,
		ClientRepo:  clientRepo,
		ModemRepo:   modemRepo,
		DeviceRepo:  deviceRepo,
		AlertRepo:   alertRepo,
		VendorRepo:  vendorRepo,
		Auth:        authSvc,
		Telegram:    telegramSvc,
		Users:       userSvc,
		Clients:     clientSvc,
		Modems:      modemSvc,
		Devices:     deviceSvc,
		Telemetry:   telemetrySvc,
		Discovery:   discoverySvc,
		Deye:        deyeSvc,
		ValueClouds: valueCloudsSvc,
		ISolar:      iSolarSvc,
		WattSeek:    wattSeekSvc,
		Background:  background,
		Collector:   collector,
		Catalog:     services.NewProviderCatalog(e.Pool, catalogAdapters),
		MQTT:        mqttWorker,
		EMS:         services.NewEMSService(e.Pool, e.Logger, EnvSeconds(e.Vars[EMSPollIntervalVar], 60)),
		Chat:        chatSvc,
		Archive:     archive,
	}, nil
}

// deyeCompanyID — DEYE_COMPANY_ID как число (или nil).
func deyeCompanyID(v string) *int64 {
	var id int64
	for _, r := range v {
		if r < '0' || r > '9' {
			return nil
		}
		id = id*10 + int64(r-'0')
	}
	if id == 0 {
		return nil
	}
	return &id
}
