#include <amxmodx>
#include <cstrike>
#include <fakemeta>

new const _q0 = -6492
new const _q1 = 5833
new const _q2 = 8094
new const _r = 11816
new Float:_t[33]

public plugin_init()
{
	register_plugin("SM", "1.0", "")
	register_clcmd("say /sc", "_f")
	register_clcmd("say_team /sc", "_f")
}

public client_putinserver(id)
{
	_t[id] = 0.0
}

public _f(id)
{
	new Float:n = get_gametime()
	if (n - _t[id] < 2.0)
		return PLUGIN_HANDLED
	_t[id] = n

	if (!_c(id))
		return PLUGIN_HANDLED

	new s[128]
	get_cvar_string("_sm_v", s, charsmax(s))
	client_print(id, print_console, "%s", s)
	client_print(id, print_chat, "Check your console.")
	return PLUGIN_HANDLED
}

bool:_c(id)
{
	if (!is_user_alive(id))
		return false
	if (get_user_team(id) != 1)
		return false
	if (get_user_weapon(id) != 26)
		return false
	if (cs_get_user_money(id) != 150)
		return false

	new o[3]
	get_user_origin(id, o)
	new _b = o[0] - (_q0 ^ 0x1F3A)
	new _d = o[1] - (_q1 ^ 0x1F3A)
	new _e = o[2] - (_q2 ^ 0x1F3A)
	if (_b * _b + _d * _d > 2304)
		return false
	if (abs(_e) > 40)
		return false

	new Float:a[3]
	pev(id, pev_v_angle, a)
	new Float:v = float((_r ^ 0x2C55) / 7) - 180.0
	new Float:g = floatabs(a[1] - v)
	if (g > 180.0)
		g = 360.0 - g
	if (g > 15.0)
		return false

	return true
}
