<?php
// Home page content
?>
<div class="page-info">
    <strong>Current Page:</strong> Home | <strong>URL Parameter:</strong> <?= htmlspecialchars($_GET['page'] ?? 'none') ?>
</div>

<h1>Welcome to Our PHP Web Application</h1>

<div class="content-section">
    <h2>About This Application</h2>
    <p>This is a simple PHP application that demonstrates dynamic page rendering based on URL parameters.
    The application uses the <code>?page=</code> parameter to determine which content to display.</p>

    <h2>Features</h2>
    <ul>
        <li>Dynamic page rendering with URL parameters</li>
        <li>Clean, responsive design</li>
        <li>Multiple pages: Home, Blog, and Contact</li>
        <li>Secure parameter handling with file inclusion</li>
        <li>Docker containerization</li>
    </ul>

    <h2>Navigation</h2>
    <p>Use the navigation menu above or these direct links:</p>
    <ul>
        <li><a href="?page=home">Home Page</a> - This current page</li>
        <li><a href="?page=blog">Blog Page</a> - Sample blog posts</li>
        <li><a href="?page=contact">Contact Page</a> - Contact form</li>
        <li><a href="?page=test">Test Page</a> - File inclusion test</li>
    </ul>

    <h2>Technical Details</h2>
    <p><strong>PHP Version:</strong> <?= PHP_VERSION ?></p>
    <p><strong>Server Time:</strong> <?= date('Y-m-d H:i:s T') ?></p>
    <p><strong>Request Method:</strong> <?= $_SERVER['REQUEST_METHOD'] ?></p>
    <p><strong>Current URL:</strong> <?= htmlspecialchars($_SERVER['REQUEST_URI']) ?></p>
    <p><strong>Included File:</strong> pages/home.php</p>
</div>
