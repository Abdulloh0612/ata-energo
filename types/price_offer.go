package types

type PriceEquipment struct {
	Kind      string `json:"kind"`
	Model     string `json:"model"`
	Spec      string `json:"spec"`
	Quantity  string `json:"quantity"`
	UnitPrice string `json:"unitPrice"`
	Amount    string `json:"amount"`
}

type PriceExtra struct {
	Name  string `json:"name"`
	Price string `json:"price"`
}

type PriceWork struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Price       string `json:"price"`
}

type PriceOffer struct {
	Title             string           `json:"title"`
	Description       string           `json:"description"`
	KW                float64          `json:"kw"`
	PV                bool             `json:"pv"`
	Phases            int              `json:"phases"`
	Equipment         []PriceEquipment `json:"equipment"`
	Extras            []PriceExtra     `json:"extras"`
	Installation      []PriceWork      `json:"installation"`
	EquipmentTotal    float64          `json:"equipmentTotal"`
	EquipmentUSD      float64          `json:"equipmentUSD"`
	InstallationTotal float64          `json:"installationTotal"`
	Total             float64          `json:"total"`
	TotalUSD          float64          `json:"totalUSD"`
	Terms             string           `json:"terms"`
}

type PriceRecord struct {
	ID       string     `json:"id"`
	Revision int        `json:"revision"`
	Offer    PriceOffer `json:"offer"`
}
