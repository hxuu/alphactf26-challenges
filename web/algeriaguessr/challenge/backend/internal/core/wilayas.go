package core

// Wilaya is one of Algeria's 58 provinces plus the seven-region grouping used
// by the contribution pool balance and admin filters.
type Wilaya struct {
	Code   int    `json:"code"`
	Name   string `json:"name"`
	Region string `json:"region"`
}

var Wilayas = []Wilaya{
	{1, "Adrar", "deep_sahara"},
	{2, "Chlef", "north"},
	{3, "Laghouat", "highlands"},
	{4, "Oum El Bouaghi", "constantine_area"},
	{5, "Batna", "constantine_area"},
	{6, "Béjaïa", "kabylie"},
	{7, "Biskra", "south"},
	{8, "Béchar", "deep_sahara"},
	{9, "Blida", "north"},
	{10, "Bouira", "kabylie"},
	{11, "Tamanrasset", "deep_sahara"},
	{12, "Tébessa", "constantine_area"},
	{13, "Tlemcen", "oran_area"},
	{14, "Tiaret", "highlands"},
	{15, "Tizi Ouzou", "kabylie"},
	{16, "Alger", "north"},
	{17, "Djelfa", "highlands"},
	{18, "Jijel", "constantine_area"},
	{19, "Sétif", "constantine_area"},
	{20, "Saïda", "highlands"},
	{21, "Skikda", "constantine_area"},
	{22, "Sidi Bel Abbès", "oran_area"},
	{23, "Annaba", "constantine_area"},
	{24, "Guelma", "constantine_area"},
	{25, "Constantine", "constantine_area"},
	{26, "Médéa", "highlands"},
	{27, "Mostaganem", "oran_area"},
	{28, "M'Sila", "highlands"},
	{29, "Mascara", "oran_area"},
	{30, "Ouargla", "south"},
	{31, "Oran", "oran_area"},
	{32, "El Bayadh", "highlands"},
	{33, "Illizi", "deep_sahara"},
	{34, "Bordj Bou Arréridj", "highlands"},
	{35, "Boumerdès", "kabylie"},
	{36, "El Tarf", "constantine_area"},
	{37, "Tindouf", "deep_sahara"},
	{38, "Tissemsilt", "highlands"},
	{39, "El Oued", "south"},
	{40, "Khenchela", "constantine_area"},
	{41, "Souk Ahras", "constantine_area"},
	{42, "Tipaza", "north"},
	{43, "Mila", "constantine_area"},
	{44, "Aïn Defla", "north"},
	{45, "Naâma", "highlands"},
	{46, "Aïn Témouchent", "oran_area"},
	{47, "Ghardaïa", "south"},
	{48, "Relizane", "oran_area"},
	{49, "Timimoun", "deep_sahara"},
	{50, "Bordj Badji Mokhtar", "deep_sahara"},
	{51, "Ouled Djellal", "south"},
	{52, "Béni Abbès", "deep_sahara"},
	{53, "In Salah", "deep_sahara"},
	{54, "In Guezzam", "deep_sahara"},
	{55, "Touggourt", "south"},
	{56, "Djanet", "deep_sahara"},
	{57, "El M'Ghair", "south"},
	{58, "El Meniaa", "south"},
}

func RegionForWilaya(code int) (string, bool) {
	if code < 1 || code > len(Wilayas) {
		return "", false
	}
	return Wilayas[code-1].Region, true
}
