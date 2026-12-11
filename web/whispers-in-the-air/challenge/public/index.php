<?php
declare(strict_types=1);

/**
 * "Whispers in the Air" - a link preview service.
 *
 * The egress filtering reproduces Nextcloud's OC\Http\Client\LocalAddressChecker
 * before the GHSA-mqrx-grp7-244m patch (server <= 24.0.7 / 23.0.11) plus the
 * short-form IPv4 fix that shipped earlier, and a DNS pinning step modelled on
 * DnsPinMiddleware. See SOLUTION.md for the upstream history.
 */

final class LocalServerException extends RuntimeException {}
final class FetchException extends RuntimeException {}
final class WhisperException extends RuntimeException {}

final class LocalAddressChecker {
	/** @var string[] */
	private const LOCAL_RANGES = [
		'100.64.0.0/10', // See RFC 6598
		'192.0.0.0/24',  // See RFC 6890
	];

	public function throwIfLocalAddress(string $uri): void {
		$host = parse_url($uri, PHP_URL_HOST);
		if (!is_string($host) || $host === '') {
			throw new LocalServerException('Could not detect any host');
		}

		// Remove brackets from IPv6 addresses
		if (strpos($host, '[') === 0 && substr($host, -1) === ']') {
			$host = substr($host, 1, -1);
		}

		// A single trailing dot means "same name, root zone": curl resolves it,
		// so the checks have to run on the bare form.
		$host = rtrim(strtolower($host), '.');

		// inet_aton() accepts 127.1, 0177.0.0.1 and 0x7f.0.0.1, so normalise before
		// the range checks. Anything filter_var() cannot read is left untouched.
		$shortForm = self::normalizeIpv4($host);
		if ($shortForm !== null) {
			$host = $shortForm;
		}

		// Disallow localhost and local network
		if ($host === 'localhost' || substr($host, -6) === '.local' || substr($host, -10) === '.localhost') {
			throw new LocalServerException('Host violates local access rules');
		}

		// Disallow hostname only
		if (substr_count($host, '.') === 0 && !filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
			throw new LocalServerException('Host violates local access rules');
		}

		$this->throwIfLocalIp($host);
	}

	public function throwIfLocalIp(string $ip): void {
		if (
			(bool)filter_var($ip, FILTER_VALIDATE_IP) &&
			(
				!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) ||
				self::inRanges($ip, self::LOCAL_RANGES)
			)
		) {
			throw new LocalServerException('Host violates local access rules');
		}

		// Also check for IPv6 IPv4 nesting, because that's not covered by filter_var.
		// The bytes are decoded rather than parsed from the text, so ::ffff:7f00:1 is
		// caught as well as ::ffff:127.0.0.1.
		if ((bool)filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
			$packed = @inet_pton($ip);
			if (is_string($packed) && strlen($packed) === 16) {
				$prefix = bin2hex(substr($packed, 0, 12));
				if ($prefix === '00000000000000000000ffff' || $prefix === '000000000000000000000000') {
					$bytes = str_split(bin2hex(substr($packed, 12)), 2);
					$embedded = implode('.', array_map('hexdec', $bytes));
					$this->throwIfLocalIp($embedded);
				}
			}
		}
	}

	/** Rewrites the addresses inet_aton() accepts into a dotted quad, or null. */
	private static function normalizeIpv4(string $host): ?string {
		$parts = explode('.', $host);
		if (count($parts) > 4) {
			return null;
		}

		$values = [];
		foreach ($parts as $part) {
			if (preg_match('/^0x([0-9a-f]+)$/', $part, $m) === 1) {
				$values[] = hexdec($m[1]);
			} elseif (preg_match('/^0([0-7]+)$/', $part, $m) === 1) {
				$values[] = octdec($m[1]);
			} elseif (preg_match('/^[0-9]+$/', $part) === 1) {
				$values[] = (int)$part;
			} else {
				return null;
			}
		}

		// The last part absorbs the remaining bytes: a, a.b, a.b.c, a.b.c.d
		$count = count($values);
		$lastBytes = 5 - $count;
		$octets = [];
		foreach ($values as $index => $value) {
			$size = $index === $count - 1 ? $lastBytes : 1;
			if ($value < 0 || $value >= 2 ** (8 * $size)) {
				return null;
			}
			for ($shift = $size - 1; $shift >= 0; $shift--) {
				$octets[] = ($value >> (8 * $shift)) & 0xFF;
			}
		}

		return implode('.', $octets);
	}

	/** Symfony\Component\HttpFoundation\IpUtils::checkIp() */
	private static function inRanges(string $ip, array $ranges): bool {
		$packed = @inet_pton($ip);
		if ($packed === false) {
			return false;
		}

		foreach ($ranges as $range) {
			[$subnet, $bits] = array_pad(explode('/', $range, 2), 2, null);
			$packedSubnet = @inet_pton($subnet);
			if ($packedSubnet === false || strlen($packedSubnet) !== strlen($packed)) {
				continue;
			}

			$bits = $bits === null ? strlen($packed) * 8 : (int)$bits;
			$bytes = intdiv($bits, 8);
			if ($bytes > 0 && strncmp($packed, $packedSubnet, $bytes) !== 0) {
				continue;
			}

			$remainder = $bits % 8;
			if ($remainder === 0) {
				return true;
			}

			$mask = (0xFF << (8 - $remainder)) & 0xFF;
			if ((ord($packed[$bytes]) & $mask) === (ord($packedSubnet[$bytes]) & $mask)) {
				return true;
			}
		}

		return false;
	}
}

/**
 * Resolves the host ourselves and pins the result for curl, so a name cannot
 * silently resolve to an internal address after the checks have run.
 *
 * @return string[] curl CURLOPT_RESOLVE entries
 */
function pinResolvedHost(string $host, int $port): array {
	if ((bool)filter_var($host, FILTER_VALIDATE_IP)) {
		return [];
	}

	$records = @dns_get_record($host, DNS_A | DNS_AAAA);
	if (!is_array($records)) {
		return [];
	}

	$checker = new LocalAddressChecker();
	$pins = [];
	foreach ($records as $record) {
		$ip = $record['ip'] ?? $record['ipv6'] ?? null;
		if (!is_string($ip) || $ip === '') {
			continue;
		}
		$checker->throwIfLocalIp($ip);
		$pins[] = $host . ':' . $port . ':' . $ip;
	}

	return $pins;
}

/**
 * @return array{status:int, host:string, body:string}
 */
function fetchLinkPreview(string $url): array {
	$scheme = strtolower((string)parse_url($url, PHP_URL_SCHEME));
	if (!in_array($scheme, ['http', 'https'], true)) {
		throw new WhisperException('this is not the whisper that gives you flag');
	}

	(new LocalAddressChecker())->throwIfLocalAddress($url);

	$host = (string)parse_url($url, PHP_URL_HOST);
	$port = (int)(parse_url($url, PHP_URL_PORT) ?? ($scheme === 'https' ? 443 : 80));
	$pins = pinResolvedHost(trim($host, '[]'), $port);

	$ch = curl_init($url);

	// The pod runs with a 256Mi limit, so a large response is read up to the cap
	// and then dropped instead of being buffered whole.
	$body = '';
	$capped = false;
	$options = [
		CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use (&$body, &$capped): int {
			$body .= $chunk;
			if (strlen($body) > 65536) {
				$body = substr($body, 0, 65536);
				$capped = true;
				return 0;
			}
			return strlen($chunk);
		},
		CURLOPT_FOLLOWLOCATION => false,
		CURLOPT_CONNECTTIMEOUT => 3,
		CURLOPT_TIMEOUT => 5,
		CURLOPT_USERAGENT => 'WhispersInTheAir/1.0 (preview)',
		CURLOPT_HTTPHEADER => ['Accept: */*'],
	];
	if ($pins !== []) {
		$options[CURLOPT_RESOLVE] = $pins;
	}
	if (defined('CURLOPT_PROTOCOLS_STR')) {
		$options[CURLOPT_PROTOCOLS_STR] = 'http,https';
	} elseif (defined('CURLOPT_PROTOCOLS')) {
		$options[CURLOPT_PROTOCOLS] = CURLPROTO_HTTP | CURLPROTO_HTTPS;
	}
	curl_setopt_array($ch, $options);

	curl_exec($ch);
	$errno = curl_errno($ch);
	$error = curl_error($ch);
	$status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
	curl_close($ch);

	// Aborting the transfer at the cap surfaces as CURLE_WRITE_ERROR; the bytes
	// already collected are still a valid preview.
	if ($errno !== 0 && !($capped && $errno === CURLE_WRITE_ERROR)) {
		throw new FetchException($error !== '' ? $error : 'Request failed');
	}

	return [
		'status' => $status,
		'host' => $host,
		'body' => substr($body, 0, 8192),
	];
}

/**
 * A search for the man himself returns what the air says about him.
 */
function rumourOf(string $query): ?string {
	if (preg_match('/^(?:johnson|j0hn50n)[\s_-]*huang$/i', $query) !== 1) {
		return null;
	}

	return implode("\n", [
		'whisper of johnson huang',
		'',
		'nobody has ever seen him type an address.',
		'he whispers it in circles - one, two, seven -',
		'and something behind the wall on port eighty answers.',
		'',
		'- overheard in the air',
	]);
}

// php -S falls back to this file for every unmatched path; only "/" is served.
$path = parse_url((string)($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
if ($path !== '/' && $path !== '/index.php') {
	http_response_code(404);
	header('Content-Type: text/plain; charset=utf-8');
	echo "no whisper at this address\n";
	exit;
}

$url = (string)($_POST['url'] ?? $_GET['url'] ?? '');
$result = null;
$error = null;
$errorTag = 'refused';

$query = trim($url);
if ($query !== '') {
	$rumour = rumourOf($query);

	if ($rumour !== null) {
		$result = ['status' => 200, 'host' => 'rumour', 'body' => $rumour];
	} else {
		try {
			$result = fetchLinkPreview($query);
		} catch (LocalServerException $e) {
			$error = 'blocked: ' . $e->getMessage();
		} catch (WhisperException $e) {
			$error = $e->getMessage();
			$errorTag = 'no whisper';
		} catch (FetchException $e) {
			$error = 'fetch failed: ' . $e->getMessage();
		}
	}
}

function h(string $value): string {
	return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Whispers in the Air</title>
<style>
	:root {
		--clay: #dfe3dc;
		--clay-lo: #ccd3ca;
		--shine: #ffffff;
		--shade: #b4bcb0;
		--ink: #1c2622;
		--muted: #55635b;
		--pine: #1c4a41;
		--amber: #a9701f;
		--clay-bad: #e5dcd7;
		--alarm: #7c3225;
		--lift: -7px -7px 15px var(--shine), 7px 7px 15px var(--shade);
		--lift-soft: -4px -4px 10px var(--shine), 4px 4px 10px var(--shade);
		--sunk: inset -5px -5px 11px var(--shine), inset 5px 5px 11px var(--shade);
		--sunk-soft: inset -3px -3px 7px var(--shine), inset 3px 3px 7px var(--shade);
		color-scheme: light;
	}

	* { box-sizing: border-box; }

	body {
		margin: 0;
		min-height: 100vh;
		padding: 52px 20px 72px;
		/* Single light source from the upper left, matching every shadow below. */
		background: radial-gradient(1100px 620px at 18% -10%, #e8ece5, transparent 72%), var(--clay);
		color: var(--ink);
		font: 16px/1.62 ui-serif, "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
		-webkit-font-smoothing: antialiased;
	}

	.column { width: 100%; max-width: 600px; margin: 0 auto; }

	h1 {
		margin: 0;
		font-size: clamp(29px, 5.6vw, 40px);
		font-weight: 400;
		line-height: 1.08;
		letter-spacing: -0.019em;
	}

	.standfirst {
		margin: 11px 0 0;
		max-width: 42ch;
		color: var(--muted);
		font-size: 15.5px;
	}

	.plate {
		margin-top: 30px;
		padding: 20px;
		border-radius: 22px;
		background: var(--clay);
		box-shadow: var(--lift);
	}

	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 12px;
	}

	.groove {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 11px;
		padding: 0 15px;
		border-radius: 13px;
		background: var(--clay-lo);
		box-shadow: var(--sunk-soft);
		transition: box-shadow .15s ease;
	}

	.groove:focus-within {
		box-shadow: var(--sunk-soft), 0 0 0 2px var(--amber);
	}

	.groove .caret {
		color: #7b8a7f;
		font: 13px/1 ui-monospace, "Cascadia Code", monospace;
	}

	.groove input {
		flex: 1;
		min-width: 0;
		padding: 14px 0;
		border: 0;
		background: transparent;
		color: var(--ink);
		font: 14px/1.4 ui-monospace, "Cascadia Code", monospace;
	}

	.groove input:focus { outline: none; }
	.groove input::placeholder { color: #6d7b71; }
	.groove input::-webkit-search-cancel-button { opacity: .45; }

	.key {
		padding: 14px 24px;
		border: 0;
		border-radius: 13px;
		background: var(--clay);
		box-shadow: var(--lift-soft);
		color: var(--pine);
		font: 500 15px/1 ui-serif, "Iowan Old Style", Palatino, Georgia, serif;
		letter-spacing: .01em;
		cursor: pointer;
		transition: box-shadow .13s ease, color .13s ease;
	}

	.key:hover { box-shadow: -5px -5px 12px var(--shine), 5px 5px 12px var(--shade); }

	.key:active,
	.key:focus-visible {
		box-shadow: var(--sunk-soft);
	}

	.key:focus-visible { outline: 2px solid var(--amber); outline-offset: 2px; }

	.ticks {
		height: 13px;
		margin: 16px 2px 0;
		border-radius: 5px;
		background-image:
			repeating-linear-gradient(90deg, rgba(28, 38, 34, .28) 0 1px, transparent 1px 10px),
			repeating-linear-gradient(90deg, rgba(28, 38, 34, .46) 0 2px, transparent 2px 50px);
		background-size: 100% 52%, 100% 100%;
		background-position: 0 100%;
		background-repeat: repeat-x;
		-webkit-mask-image: linear-gradient(90deg, #000 0 66%, transparent 94%);
		mask-image: linear-gradient(90deg, #000 0 66%, transparent 94%);
	}

	.policy {
		margin: 15px 2px 0;
		color: var(--muted);
		font-size: 13.5px;
		font-style: italic;
		max-width: 52ch;
	}

	.idle {
		margin: 16px 2px 0;
		color: var(--muted);
		font-size: 14.5px;
	}

	.transcript {
		margin-top: 20px;
		border-radius: 16px;
		background: var(--clay-lo);
		box-shadow: var(--sunk);
		overflow: hidden;
		animation: settle .19s ease-out;
	}

	@keyframes settle {
		from { opacity: 0; transform: translateY(3px); }
		to { opacity: 1; transform: translateY(0); }
	}

	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 16px;
		padding: 11px 16px 10px;
		font: 12px/1.4 ui-monospace, "Cascadia Code", monospace;
		color: #46554e;
	}

	.meta .chip { white-space: nowrap; }

	.meta .chip.lead {
		color: #121a16;
		font-weight: 600;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.meta .chip.ok { color: var(--pine); }
	.meta .chip.bad { color: var(--alarm); }

	.transcript pre {
		margin: 0;
		padding: 2px 16px 15px;
		max-height: 400px;
		overflow: auto;
		font: 12.5px/1.7 ui-monospace, "Cascadia Code", monospace;
		color: #16211c;
		white-space: pre-wrap;
		word-break: break-word;
		tab-size: 2;
	}

	.err {
		margin-top: 20px;
		padding: 13px 16px;
		border-radius: 16px;
		background: var(--clay-bad);
		box-shadow: inset -4px -4px 9px rgba(255, 255, 255, .62), inset 4px 4px 9px rgba(124, 50, 37, .17);
		color: var(--alarm);
		font-size: 14.5px;
		display: flex;
		flex-wrap: wrap;
		gap: 4px 10px;
		animation: settle .19s ease-out;
	}

	.err .chip {
		font: 12px/1.5 ui-monospace, "Cascadia Code", monospace;
		color: var(--alarm);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	@media (prefers-reduced-motion: reduce) {
		.transcript, .err { animation: none; }
	}

	@media (max-width: 560px) {
		body { padding-top: 34px; }
		.plate { padding: 16px; border-radius: 20px; }
		form { grid-template-columns: 1fr; }
		.key { width: 100%; padding: 13px 20px; }
	}
</style>
</head>
<body>
<div class="column">
	<h1>Whispers in the Air</h1>
	<p class="standfirst">The air keeps what people say about each other. Search a name,
		an address, a rumour.</p>

	<div class="plate">
		<form method="post" action="/">
			<label class="groove">
				<span class="caret">&gt;</span>
				<input type="search" name="url" spellcheck="false"
					placeholder="search for whispers of anyone" value="<?= h($url) ?>" required>
			</label>
			<button class="key" type="submit">Search</button>
		</form>

		<div class="ticks"></div>

		<p class="policy">Denzeno policy : we accept the whispers of the public , we keep the internal ones on ourselfs</p>

		<?php if ($error !== null): ?>
			<div class="err"><span class="chip bad"><?= h($errorTag) ?></span><span><?= h($error) ?></span></div>
		<?php elseif ($result !== null): ?>
			<div class="transcript">
				<div class="meta">
					<span class="chip lead"><?= h($result['host']) ?></span>
					<span class="chip <?= $result['status'] >= 200 && $result['status'] < 300 ? 'ok' : 'bad' ?>">HTTP <?= $result['status'] ?></span>
					<span class="chip"><?= strlen($result['body']) ?> bytes</span>
				</div>
				<pre><?= h($result['body']) ?></pre>
			</div>
		<?php elseif ($url === ''): ?>
			<p class="idle">Nothing on frequency yet. Try a name, or an address you believe is quiet.</p>
		<?php endif; ?>
	</div>
</div>
</body>
</html>
