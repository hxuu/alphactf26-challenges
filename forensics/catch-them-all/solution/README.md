# Catch Them All — solution

**Flag:** `Alphactf{P0k3mOn_g0tT4_C4tch_Th3m_4ll!!_Wh4t_th3_H3ll_1S_Plc}` (change with `--flag`)

**Player file:** `plc_capture.pcap`, hosted on MEGA (link in `kona.yaml`) (15 min, 8220 packets, Modbus/TCP on port 502)

## Scenario
A water treatment plant. In the capture:

| Host | Role | Traffic |
|---|---|---|
| 10.10.20.10 | PLC ("AquaLogic Controls AL-PLC 3400") | Modbus server, port 502 |
| 10.10.20.21 | HMI | Polls every second for the whole capture: FC 3 (setpoints), FC 4 (sensors), FC 1 (pumps). A few operator writes (FC 5, FC 6). |
| 10.10.20.35 | Engineering workstation | t≈140 s: device ID (FC 43), pushes a recipe with FC 16 to registers 0–5 (legit FC 16 decoy). |
| 10.10.20.77 | Attacker | t≈512 s: device ID, maps registers (FC 3 at 0, 8, 0x100, 0x1000), reads coils, switches mode to manual, raises the chlorine setpoint 120 → 950, stops the backwash pump. Then writes the flag. |

## Where the flag is
The attacker writes the flag into the unused holding-register block at **0x1000–0x101e**
with 15 **Write Multiple Registers (FC 16)** requests of 1–3 registers each.
- Each register holds 2 ASCII characters (big endian).
- The writes are sent **out of order** (first write is 0x1014). The register address
  (`modbus.reference_num`) gives the real order.
- The first chunk is never the one starting with `Alph`, and no frame contains `Alphactf{`,
  so a strings search doesn't solve it.

## Solve
1. Statistics → Conversations: three clients talk to the PLC. 10.10.20.77 appears once, mid-capture.
2. Filter `modbus.func_code == 16`. Two writes come from the engineering workstation (small numbers,
   registers 0–5); fifteen come from 10.10.20.77 to addresses 4096+.
3. For each attacker write, note the reference number and register values.
   Sort by address, convert each 16-bit value to 2 ASCII characters, join.

Script: `python3 solve/solve.py plc_capture.pcap`.
tshark one-liner for the data:
`tshark -r plc_capture.pcap -Y "modbus.func_code==16 && ip.src==10.10.20.77 && tcp.dstport==502" -T fields -e modbus.reference_num -e modbus.regval_uint16`

## Regenerate
`python3 gen_pcap.py [--flag 'Alphactf{...}'] [--seed 1337] [--out plc_capture.pcap]`.
Same seed → same capture. A different seed changes the chunk sizes, write order and noise.

## Description for players (draft)
> A water treatment plant reported its chlorine dosing going wild for no reason. The operators
> swear they didn't touch anything. We pulled a capture from the control network switch.
> Find out what happened, and what the intruder left behind in the PLC.
>
> Attachment: `plc_capture.pcap`. Flag format: `Alphactf{...}`
SHA-256 of the published pcap: `35051971dd4f00b01d779229b6979fd80a2e1885dbbd8332f046ff61f2d0767d` (gen_pcap.py, seed 1337, default flag).
