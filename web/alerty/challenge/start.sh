#!/bin/sh
# Internal flag service: loopback only, the only process that sees FLAG.
node /app/flagsvc/index.js &
# Public web app: started without FLAG in its environment.
exec env -u FLAG node /app/app/app.js
