#!/bin/sh
node /app/flagsvc/index.js &
exec env -u FLAG node /app/app/app.js
