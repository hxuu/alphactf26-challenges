/*
 * THE VAULT reference solver (organizer QA artifact).
 *
 * Frida 17 no longer bundles the Java bridge in raw scripts; the Frida CLI
 * does, so load this file with the CLI:
 *
 *   frida -U -f club.alphactf.vault -l frida_solve.js
 *
 * With a Gadget-repackaged APK listening on 27042:
 *
 *   adb forward tcp:27042 tcp:27042
 *   frida -H 127.0.0.1:27042 -n Gadget -l frida_solve.js
 */
var attempts = 0;

function scan() {
    attempts += 1;
    Java.perform(function () {
        var ActivityThread = Java.use('android.app.ActivityThread');
        var application = ActivityThread.currentApplication();
        if (application === null) {
            retry('application is not ready');
            return;
        }

        var context = application.getApplicationContext();
        var Repository = Java.use('club.alphactf.vault.VaultRepository');
        var Bank = Java.use('club.alphactf.vault.crypto.DecoderBank');

        var envelope;
        try {
            envelope = Repository.readEnvelope(context);
        } catch (error) {
            retry('readEnvelope failed: ' + error);
            return;
        }

        var base = [];
        for (var i = 0; i < envelope.length; i++) {
            base.push(envelope[i] & 0xff);
        }
        console.log('[*] envelope bytes: ' + base.length);

        var found = 0;
        for (var index = 1; index <= 100; index++) {
            var name = 'd' + ('00' + index).slice(-3);
            var input = Java.array('byte', base.slice());
            var result = Bank[name](input);
            var bytes = [];
            for (var j = 0; j < result.length; j++) {
                bytes.push(result[j] & 0xff);
            }
            if (bytes.length === 96 &&
                bytes[0] === 0x56 && bytes[1] === 0x4c &&
                bytes[2] === 0x54 && bytes[3] === 0x31) {
                found += 1;
                console.log('[+] candidate ' + name + ' returned VLT1');
                console.log('[+] record: ' + hex(bytes));
                var flagLength = (bytes[5] << 8) | bytes[6];
                var flag = '';
                for (var k = 0; k < flagLength; k++) {
                    flag += String.fromCharCode(bytes[7 + k]);
                }
                console.log('[+] flag: ' + flag);
            }
        }

        if (found === 1) {
            console.log('[*] exactly one candidate matched');
        } else if (found === 0 && attempts < 6) {
            retry('no match yet; runtime may still be initializing');
        } else {
            console.log('[-] unexpected match count: ' + found);
        }
    });
}

function retry(reason) {
    console.log('[*] ' + reason + ' (attempt ' + attempts + ')');
    if (attempts < 6) {
        setTimeout(scan, 1500);
    }
}

function hex(bytes) {
    return bytes.map(function (b) {
        return ('0' + b.toString(16)).slice(-2);
    }).join('');
}

setTimeout(scan, 2500);
