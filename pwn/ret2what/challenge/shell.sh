#!/bin/sh
cd /home/ctf
exec env -u FLAG HOME=/home/ctf USER=ctf LOGNAME=ctf setpriv --reuid=10001 --regid=10001 --clear-groups /bin/bash -i
