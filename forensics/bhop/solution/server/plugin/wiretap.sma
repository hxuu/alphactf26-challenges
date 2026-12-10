/*
 * de_wiretap - AlphaCTF network forensics challenge (author-side source, NOT for players)
 *
 * Part 1: a spectrogram hidden in sound/dust2pro/welcome.wav, which every client downloads
 *         (sent over the munged UDP netchan as bz2-compressed file fragments), hidden among
 *         decoy resources of a fake "dust2pro" server pack
 * Part 2: sent out-of-band by the Metamod plugin (mmplugin/wiretap_oob.cpp); also kept
 *         here as a public server cvar -> visible with an A2S_RULES query
 * Part 3: two fake clients, admin_1 and admin_2, talk in a "private admin chat".
 *         Each line is sent to every player as a custom user message "AdminChat"
 *         (byte sender, string name, string text). The CS client has no handler for it,
 *         so nothing is displayed, but the text is in every player's (munged) packets.
 */
#include <amxmodx>
#include <fakemeta>

#define PLUGIN  "wiretap"
#define VERSION "1.0"
#define AUTHOR  "AlphaCTF"

#define TASK_CHAT       7700
#define TASK_BOTS       7701
#define LINE_DELAY      4.0     // seconds between two chat lines

new const PART2[] = "_4R3_4_KZ";
new const PART3[] = "_Pl4y3r_0r_M4yB3_Bh0P!?!?!?_Pl4yer!}";

new const BOT_NAMES[2][] = { "admin_1", "admin_2" };
// {speaker (0 = admin_1, 1 = admin_2), channel (v = public chat, h = hidden admin chat), text}
// PART3 is inserted where the text is "%s"; empty lines are pauses
new const CHAT[][] = {
	"0vyo, you there?",
	"1vyeah. ops asked me to pass you the third part of the flag",
	"0vnot here, everyone on the server can read this chat",
	"1vok, sending it on our admin channel",
	"1hThird part of the flag : %s",
	"0vgot it. thanks",
	"", "", "", ""
};

new g_msgSayText;
new g_bots[2];
new g_line;
// Precached sounds/files go in the resource list: clients that don't have them download them on connect
new const SND_WELCOME[]     = "dust2pro/welcome.wav";      // part 1 (spectrogram) - only downloaded, never played
new const SND_ROUND_START[] = "dust2pro/round_start.wav";  // decoy
new const SND_ROUND_END[]   = "dust2pro/round_end.wav";    // decoy
new const GFX_LOGO[]        = "gfx/dust2pro/logo.bmp";     // decoy

public plugin_precache()
{
	precache_sound(SND_WELCOME);
	precache_sound(SND_ROUND_START);
	precache_sound(SND_ROUND_END);
	precache_generic(GFX_LOGO);
}

public plugin_init()
{
	register_plugin(PLUGIN, VERSION, AUTHOR);

	// FCVAR_SERVER => listed in A2S_RULES answers
	create_cvar("wiretap_part2", PART2, FCVAR_SERVER);
	register_logevent("on_round_start", 2, "1=Round_Start");
	register_logevent("on_round_end", 2, "1=Round_End");

	g_msgSayText = get_user_msgid("SayText");

	set_task(3.0, "create_bots", TASK_BOTS);
	set_task(LINE_DELAY, "chat_tick", TASK_CHAT, _, _, "b");
}

public create_bots()
{
	for (new i = 0; i < 2; i++)
	{
		if (g_bots[i] && is_user_connected(g_bots[i]))
			continue;

		new id = engfunc(EngFunc_CreateFakeClient, BOT_NAMES[i]);
		if (!id)
		{
			log_amx("could not create %s (server full?)", BOT_NAMES[i]);
			continue;
		}
		engfunc(EngFunc_FreeEntPrivateData, id);
		dllfunc(MetaFunc_CallGameEntity, "player", id);
		set_user_info(id, "rate", "3500");
		set_user_info(id, "cl_updaterate", "30");
		set_user_info(id, "cl_lw", "0");
		set_user_info(id, "cl_lc", "0");

		new reject[128];
		dllfunc(DLLFunc_ClientConnect, id, BOT_NAMES[i], "127.0.0.1", reject);
		dllfunc(DLLFunc_ClientPutInServer, id);
		set_pev(id, pev_flags, pev(id, pev_flags) | FL_FAKECLIENT);
		// Empty entity name: ReGameDLL's bot_quota logic then neither counts nor kicks these two
		// (it would kick team-less fake clients first whenever players join). The scoreboard and
		// "status" still show the userinfo name.
		set_pev(id, pev_netname, "");
		g_bots[i] = id;
		log_amx("%s joined (slot %d)", BOT_NAMES[i], id);
	}
}

public client_disconnected(id)
{
	remove_task(id);
	for (new i = 0; i < 2; i++)
		if (g_bots[i] == id)
		{
			g_bots[i] = 0;
			set_task(3.0, "create_bots", TASK_BOTS);
		}
}

public on_round_start()
{
	client_cmd(0, "spk dust2pro/round_start");
}

public on_round_end()
{
	client_cmd(0, "spk dust2pro/round_end");
}

public chat_tick()
{
	new line = g_line;
	g_line = (g_line + 1) % sizeof(CHAT);
	if (!CHAT[line][0])
		return; // pause between two loops

	new players[32], num;
	get_players(players, num, "ch"); // real clients only (no bots, no HLTV)

	new who = CHAT[line][0] - '0';
	new bool:hidden = CHAT[line][1] == 'h';
	new text[160];
	formatex(text, charsmax(text), CHAT[line][2], PART3);

	for (new p = 0; p < num; p++)
	{
		if (hidden)
		{
			// the hidden line is sent by the Metamod plugin (mmplugin/wiretap_oob.cpp) as the
			// custom user message AdminChat; the client has no handler for it, so nothing is shown
			if (p == 0)
				server_cmd("wiretap_admin_line %d", g_bots[who]);
		}
		else
		{
			// normal chat line, shown in the chat area like a player's "say"
			new chat[192];
			formatex(chat, charsmax(chat), "^x03%s^x01 :  %s^n", BOT_NAMES[who], text);
			message_begin(MSG_ONE, g_msgSayText, _, players[p]);
			write_byte(g_bots[who]);
			write_string(chat);
			message_end();
		}
	}
}
