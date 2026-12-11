const http = require('http');
const https = require('https');

const PORT = 6767;
const FLAG = process.env.FLAG || 'Alphactf{fake_flag}';

const server = http.createServer((req, res) => {
    if (req.method === 'POST') {
        const remoteUrl = req.headers['x-remote'];

        if (remoteUrl) {
            try {
                const parsedUrl = new URL(remoteUrl);
                const client = parsedUrl.protocol === 'https:' ? https : http;

                const options = {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'text/plain',
                        'Content-Length': Buffer.byteLength(FLAG)
                    }
                };

                const remoteReq = client.request(remoteUrl, options, () => {});

                remoteReq.on('error', (err) => {});
                remoteReq.write(FLAG);
                remoteReq.end();

            } catch (error) {}
        } else {
            // no x-remote :)
        }
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('OK\n');
});

server.listen(PORT, '127.0.0.1', () => {
    console.log(`[+] Lightweight server running on http://localhost:${PORT}`);
});
