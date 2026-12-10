<?php
declare(strict_types=1);

/**
 * Internal vault service. Serves nothing but /flag.
 *
 * Router script for the PHP built-in server:
 *   php -S 127.0.0.1:8081 /srv/flagd.php
 */

$flag = getenv('FLAG') ?: 'Alphactf{J0hn50n_Huang_W1sp3r_W1th_C1rcl3d_D1g1ts}';
$path = (string)(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');

header('Server: vaultd/1.4');
header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: no-store');

if ($path !== '/flag') {
	http_response_code(404);
	echo 'not found';
	exit;
}

echo $flag;
