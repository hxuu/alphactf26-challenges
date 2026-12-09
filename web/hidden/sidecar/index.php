<?php

$page = isset($_GET['page']) ? $_GET['page'] : 'home';
$allowed_pages = ['home', 'blog', 'contact', 'test'];

function render_header($title = "PHP Web App") {
    return '
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>' . htmlspecialchars($title) . '</title>
        <style>
            * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }
            body {
                font-family: Arial, sans-serif;
                line-height: 1.6;
                color: #333;
                background-color: #f4f4f4;
            }
            .container {
                max-width: 1200px;
                margin: 0 auto;
                padding: 0 20px;
            }
            header {
                background: #2c3e50;
                color: white;
                padding: 1rem 0;
                margin-bottom: 2rem;
            }
            nav ul {
                list-style: none;
                display: flex;
                justify-content: center;
                gap: 2rem;
                margin-top: 1rem;
            }
            nav a {
                color: white;
                text-decoration: none;
                padding: 0.5rem 1rem;
                border-radius: 4px;
                transition: background 0.3s;
            }
            nav a:hover, nav a.active {
                background: #34495e;
            }
            main {
                background: white;
                padding: 2rem;
                border-radius: 8px;
                box-shadow: 0 2px 10px rgba(0,0,0,0.1);
                margin-bottom: 2rem;
                min-height: 400px;
            }
            h1, h2 {
                color: #2c3e50;
                margin-bottom: 1rem;
            }
            .page-info {
                background: #ecf0f1;
                padding: 1rem;
                border-radius: 4px;
                margin-bottom: 2rem;
                font-size: 0.9em;
                color: #666;
            }
            .content-section {
                margin-bottom: 2rem;
            }
            .blog-post {
                border-left: 4px solid #3498db;
                padding-left: 1rem;
                margin-bottom: 2rem;
            }
            .contact-form {
                max-width: 600px;
            }
            .form-group {
                margin-bottom: 1rem;
            }
            .form-group label {
                display: block;
                margin-bottom: 0.5rem;
                font-weight: bold;
            }
            .form-group input,
            .form-group textarea {
                width: 100%;
                padding: 0.8rem;
                border: 1px solid #ddd;
                border-radius: 4px;
                font-size: 1rem;
            }
            .btn {
                background: #3498db;
                color: white;
                padding: 0.8rem 2rem;
                border: none;
                border-radius: 4px;
                cursor: pointer;
                font-size: 1rem;
            }
            .btn:hover {
                background: #2980b9;
            }
            footer {
                text-align: center;
                padding: 2rem 0;
                color: #666;
                border-top: 1px solid #ddd;
                margin-top: 2rem;
            }
        </style>
    </head>
    <body>
        <header>
            <div class="container">
                <h1>🌐 PHP Web Application</h1>
                <nav>
                    <ul>
                        <li><a href="?page=home" class="' . ($GLOBALS['page'] == 'home' ? 'active' : '') . '">🏠 Home</a></li>
                        <li><a href="?page=blog" class="' . ($GLOBALS['page'] == 'blog' ? 'active' : '') . '">📝 Blog</a></li>
                        <li><a href="?page=contact" class="' . ($GLOBALS['page'] == 'contact' ? 'active' : '') . '">📧 Contact</a></li>
                        <li><a href="?page=test" class="' . ($GLOBALS['page'] == 'test' ? 'active' : '') . '">🧪 Test</a></li>
                    </ul>
                </nav>
            </div>
        </header>
        <div class="container">
            <main>';
}

function render_footer() {
    return '
            </main>
            <footer>
                <p>&copy; 2025 PHP Web App | Served by PHP ' . PHP_VERSION . ' | Current Page: ' . htmlspecialchars($GLOBALS['page']) . '</p>
                <p>File Structure: index.php + pages/' . htmlspecialchars($GLOBALS['page']) . '.php</p>
            </footer>
        </div>
    </body>
    </html>';
}

echo render_header();


$blacklist = [
    '../', '..\\',
    'filter','file', 'ftp', 'tar', 'gz', 'rar',
    'php', 'phar', 'zip', 'data', 'expect', 'glob',
    'zlib', 'bzip2', 'compress.zlib', 'ogg', 'ssh2',
    '%00', '%2e', '%2f', '%5c', '%25', '%',
    '.txt'

];



$user_agent = isset($_SERVER['HTTP_USER_AGENT']) ? $_SERVER['HTTP_USER_AGENT'] : 'unknown';

foreach ($blacklist as $item) {
    if (stripos($user_agent, $item) !== false) {
        die("Blocked: disallowed content detected in User-Agent.");
    }
}

if (in_array($page, $allowed_pages, true)) {
    include __DIR__ . '/pages/' . $page . '.php';
} else {
    $page = urldecode($page);
    $page = urldecode($page);

    $page_lower = strtolower($page);

    foreach ($blacklist as $item) {
        if (strpos($page_lower, $item) !== false) {
            die("Blocked: disallowed content detected.");
        }
    }

    include $page;
}

echo render_footer();
?>
