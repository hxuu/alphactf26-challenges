<?php
// Blog page content
?>
<div class="page-info">
    <strong>Current Page:</strong> Blog | <strong>URL Parameter:</strong> <?= htmlspecialchars($_GET['page'] ?? 'none') ?>
</div>

<h1>📝 Blog Posts</h1>

<div class="content-section">
    <div class="blog-post">
        <h2>Building Modern PHP Applications</h2>
        <p><em>Posted on <?= date('F j, Y') ?></em></p>
        <p>PHP continues to evolve as a powerful server-side scripting language. With PHP 8.x, we have seen
        significant improvements in performance, type safety, and developer experience. This blog post explores
        the latest features and best practices for building modern PHP applications.</p>
        <p>Key topics covered:</p>
        <ul>
            <li>PHP 8.x new features and improvements</li>
            <li>Modern PHP frameworks and tools</li>
            <li>Docker containerization for PHP apps</li>
            <li>Security best practices</li>
        </ul>
    </div>

    <div class="blog-post">
        <h2>Docker and PHP: A Perfect Match</h2>
        <p><em>Posted on <?= date('F j, Y', strtotime('-3 days')) ?></em></p>
        <p>Containerizing PHP applications with Docker provides numerous benefits including consistency across
        environments, easy deployment, and scalability. This post demonstrates how to create efficient Docker
        containers for PHP applications.</p>
        <p>We cover:</p>
        <ul>
            <li>Creating optimized PHP Docker images</li>
            <li>Multi-stage builds for production</li>
            <li>Docker Compose for local development</li>
            <li>Best practices for security and performance</li>
        </ul>
    </div>

    <div class="blog-post">
        <h2>File Inclusion in PHP</h2>
        <p><em>Posted on <?= date('F j, Y', strtotime('-1 week')) ?></em></p>
        <p>This application now demonstrates secure file inclusion based on URL parameters. Each page is stored
        in a separate file and included dynamically using PHP's include function.</p>
        <p>Security considerations:</p>
        <ul>
            <li>Input validation and sanitization</li>
            <li>Whitelist approach for allowed values</li>
            <li>Preventing directory traversal attacks</li>
            <li>Safe file inclusion practices</li>
        </ul>
    </div>

    <div class="blog-post">
        <h2>Multi-Container Applications</h2>
        <p><em>Posted on <?= date('F j, Y', strtotime('-2 weeks')) ?></em></p>
        <p>This PHP application is part of a larger multi-container setup that includes Flask applications,
        Nginx reverse proxy, and database services. Learn how to orchestrate multiple services with Docker Compose.</p>
    </div>
</div>
