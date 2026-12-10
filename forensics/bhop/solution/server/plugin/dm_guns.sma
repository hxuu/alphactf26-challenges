/*
 * dm_guns - deathmatch gun menu for the AlphaCTF CS 1.6 server (cosmetic, not part of the challenge)
 *
 * On every respawn: weapons stripped, knife + kevlar/helmet + grenades given, then a menu
 * to pick a primary and a pistol (or reuse the last setup). "Same every time" skips the menu
 * until the player types /guns again.
 */
#include <amxmodx>
#include <cstrike>
#include <fun>
#include <hamsandwich>

#define PLUGIN  "DM Guns"
#define VERSION "1.0"
#define AUTHOR  "AlphaCTF"

new const PRIMARY_NAMES[][] = {
	"M4A1", "AK-47", "AWP", "Scout", "AUG", "SG 552", "FAMAS", "Galil",
	"MP5 Navy", "P90", "UMP45", "M249", "XM1014", "M3"
};
new const PRIMARY_ITEMS[][] = {
	"weapon_m4a1", "weapon_ak47", "weapon_awp", "weapon_scout", "weapon_aug", "weapon_sg552",
	"weapon_famas", "weapon_galil", "weapon_mp5navy", "weapon_p90", "weapon_ump45", "weapon_m249",
	"weapon_xm1014", "weapon_m3"
};
new const PRIMARY_IDS[] = {
	CSW_M4A1, CSW_AK47, CSW_AWP, CSW_SCOUT, CSW_AUG, CSW_SG552, CSW_FAMAS, CSW_GALIL,
	CSW_MP5NAVY, CSW_P90, CSW_UMP45, CSW_M249, CSW_XM1014, CSW_M3
};

new const SECONDARY_NAMES[][] = { "Desert Eagle", "USP", "Glock 18", "Dual Elites", "Five-SeveN", "P228" };
new const SECONDARY_ITEMS[][] = {
	"weapon_deagle", "weapon_usp", "weapon_glock18", "weapon_elite", "weapon_fiveseven", "weapon_p228"
};
new const SECONDARY_IDS[] = { CSW_DEAGLE, CSW_USP, CSW_GLOCK18, CSW_ELITE, CSW_FIVESEVEN, CSW_P228 };

// full backpack ammo per weapon id
new const MAX_BPAMMO[CSW_P90 + 1] = {
	0, 52, 0, 90, 1, 32, 1, 100, 90, 1, 120, 100, 100, 90, 90, 90, 100, 120,
	30, 120, 200, 32, 90, 120, 90, 2, 35, 90, 90, 0, 100
};

new g_primary[33] = { -1, ... };
new g_secondary[33] = { -1, ... };
new bool:g_remember[33];
new bool:g_picked[33];   // already got guns this life

public plugin_init()
{
	register_plugin(PLUGIN, VERSION, AUTHOR);
	RegisterHam(Ham_Spawn, "player", "on_spawn", 1);

	register_clcmd("say /guns", "cmd_guns");
	register_clcmd("say guns", "cmd_guns");
	register_clcmd("say /weapons", "cmd_guns");
	register_clcmd("say_team /guns", "cmd_guns");
	register_clcmd("guns", "cmd_guns");
}

public client_putinserver(id)
{
	g_primary[id] = -1;
	g_secondary[id] = -1;
	g_remember[id] = false;
	g_picked[id] = false;
}

public on_spawn(id)
{
	if (!is_user_alive(id) || is_user_bot(id))
		return HAM_IGNORED;

	g_picked[id] = false;
	strip_user_weapons(id);
	give_item(id, "weapon_knife");
	cs_set_user_armor(id, 100, CS_ARMOR_VESTHELM);
	give_item(id, "weapon_hegrenade");
	give_item(id, "weapon_flashbang");

	if (g_remember[id] && g_primary[id] >= 0 && g_secondary[id] >= 0)
	{
		give_loadout(id);
		return HAM_IGNORED;
	}
	// small delay so the menu isn't eaten by the respawn screen fade
	set_task(0.2, "show_main_menu", id);
	return HAM_IGNORED;
}

public cmd_guns(id)
{
	g_remember[id] = false;
	if (is_user_alive(id) && !g_picked[id])
		show_main_menu(id);
	else
		client_print(id, print_chat, "[DM] Gun menu re-enabled, it will show on your next respawn.");
	return PLUGIN_CONTINUE;
}

public show_main_menu(id)
{
	if (!is_user_alive(id))
		return;
	if (g_primary[id] < 0 || g_secondary[id] < 0)
	{
		show_primary_menu(id);
		return;
	}
	new title[96];
	formatex(title, charsmax(title), "\yWeapons^n\dLast: %s + %s", PRIMARY_NAMES[g_primary[id]], SECONDARY_NAMES[g_secondary[id]]);
	new menu = menu_create(title, "main_handler");
	menu_additem(menu, "New weapons");
	menu_additem(menu, "Previous setup");
	menu_additem(menu, "Previous setup + don't show menu again");
	menu_setprop(menu, MPROP_EXIT, MEXIT_ALL);
	menu_display(id, menu);
}

public main_handler(id, menu, item)
{
	menu_destroy(menu);
	if (item < 0 || !is_user_alive(id) || g_picked[id])
		return PLUGIN_HANDLED;
	switch (item)
	{
		case 0: show_primary_menu(id);
		case 1: give_loadout(id);
		case 2:
		{
			g_remember[id] = true;
			give_loadout(id);
			client_print(id, print_chat, "[DM] Say /guns to bring the gun menu back.");
		}
	}
	return PLUGIN_HANDLED;
}

show_primary_menu(id)
{
	new menu = menu_create("\yPrimary weapon", "primary_handler");
	for (new i = 0; i < sizeof PRIMARY_NAMES; i++)
		menu_additem(menu, PRIMARY_NAMES[i]);
	menu_display(id, menu);
}

public primary_handler(id, menu, item)
{
	menu_destroy(menu);
	if (item < 0 || !is_user_alive(id) || g_picked[id])
		return PLUGIN_HANDLED;
	g_primary[id] = item;
	new menu2 = menu_create("\ySecondary weapon", "secondary_handler");
	for (new i = 0; i < sizeof SECONDARY_NAMES; i++)
		menu_additem(menu2, SECONDARY_NAMES[i]);
	menu_display(id, menu2);
	return PLUGIN_HANDLED;
}

public secondary_handler(id, menu, item)
{
	menu_destroy(menu);
	if (item < 0 || !is_user_alive(id) || g_picked[id])
		return PLUGIN_HANDLED;
	g_secondary[id] = item;
	give_loadout(id);
	return PLUGIN_HANDLED;
}

give_loadout(id)
{
	if (!is_user_alive(id) || g_picked[id])
		return;
	g_picked[id] = true;
	new p = g_primary[id], s = g_secondary[id];
	give_item(id, SECONDARY_ITEMS[s]);
	cs_set_user_bpammo(id, SECONDARY_IDS[s], MAX_BPAMMO[SECONDARY_IDS[s]]);
	give_item(id, PRIMARY_ITEMS[p]);
	cs_set_user_bpammo(id, PRIMARY_IDS[p], MAX_BPAMMO[PRIMARY_IDS[p]]);
	engclient_cmd(id, PRIMARY_ITEMS[p]);
}
