package core

// Country is one entry of the global country model. Code is the ISO 3166-1
// numeric code stored in the existing images.wilaya integer column; Continent
// is the existing region string used by the admin filters.
type Country struct {
	Code      int
	Name      string
	Continent string
}

// Countries is the 50-country seed set used by AlphaGuesser.
var Countries = []Country{
	{250, "France", "Europe"},
	{826, "United Kingdom", "Europe"},
	{380, "Italy", "Europe"},
	{724, "Spain", "Europe"},
	{276, "Germany", "Europe"},
	{528, "Netherlands", "Europe"},
	{203, "Czechia", "Europe"},
	{40, "Austria", "Europe"},
	{620, "Portugal", "Europe"},
	{56, "Belgium", "Europe"},
	{208, "Denmark", "Europe"},
	{752, "Sweden", "Europe"},
	{578, "Norway", "Europe"},
	{246, "Finland", "Europe"},
	{352, "Iceland", "Europe"},
	{372, "Ireland", "Europe"},
	{300, "Greece", "Europe"},
	{792, "Turkey", "Europe"},
	{818, "Egypt", "Africa"},
	{504, "Morocco", "Africa"},
	{788, "Tunisia", "Africa"},
	{686, "Senegal", "Africa"},
	{404, "Kenya", "Africa"},
	{710, "South Africa", "Africa"},
	{288, "Ghana", "Africa"},
	{231, "Ethiopia", "Africa"},
	{566, "Nigeria", "Africa"},
	{646, "Rwanda", "Africa"},
	{840, "United States", "Americas"},
	{124, "Canada", "Americas"},
	{484, "Mexico", "Americas"},
	{32, "Argentina", "Americas"},
	{76, "Brazil", "Americas"},
	{604, "Peru", "Americas"},
	{152, "Chile", "Americas"},
	{170, "Colombia", "Americas"},
	{192, "Cuba", "Americas"},
	{858, "Uruguay", "Americas"},
	{392, "Japan", "Asia"},
	{410, "South Korea", "Asia"},
	{156, "China", "Asia"},
	{344, "Hong Kong", "Asia"},
	{764, "Thailand", "Asia"},
	{702, "Singapore", "Asia"},
	{356, "India", "Asia"},
	{704, "Vietnam", "Asia"},
	{784, "United Arab Emirates", "Asia"},
	{400, "Jordan", "Asia"},
	{36, "Australia", "Oceania"},
	{554, "New Zealand", "Oceania"},
}

var countryByCode = func() map[int]Country {
	m := make(map[int]Country, len(Countries))
	for _, c := range Countries {
		m[c.Code] = c
	}
	return m
}()

// RegionForCountry returns the continent for an ISO numeric country code.
func RegionForCountry(code int) (string, bool) {
	c, ok := countryByCode[code]
	if !ok {
		return "", false
	}
	return c.Continent, true
}
