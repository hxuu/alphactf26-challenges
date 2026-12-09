<?php
// Contact page content
$message = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $name = htmlspecialchars($_POST['name'] ?? '');
    $email = htmlspecialchars($_POST['email'] ?? '');
    $subject = htmlspecialchars($_POST['subject'] ?? '');
    $msg = htmlspecialchars($_POST['message'] ?? '');

    if (!empty($name) && !empty($email) && !empty($msg)) {
        $message = '<div style="background: #d4edda; color: #155724; padding: 1rem; border-radius: 4px; margin-bottom: 2rem;">
            <strong>Thank you, ' . $name . '!</strong> Your message has been received. We\'ll get back to you at ' . $email . ' soon.
        </div>';
    } else {
        $message = '<div style="background: #f8d7da; color: #721c24; padding: 1rem; border-radius: 4px; margin-bottom: 2rem;">
            <strong>Error:</strong> Please fill in all required fields.
        </div>';
    }
}
?>

<div class="page-info">
    <strong>Current Page:</strong> Contact | <strong>URL Parameter:</strong> <?= htmlspecialchars($_GET['page'] ?? 'none') ?>
</div>

<h1>📧 Contact Us</h1>

<?= $message ?>

<div class="content-section">
    <p>Get in touch with us using the form below. We'd love to hear from you!</p>

    <form method="POST" class="contact-form">
        <div class="form-group">
            <label for="name">Name *</label>
            <input type="text" id="name" name="name" required
                   value="<?= htmlspecialchars($_POST['name'] ?? '') ?>">
        </div>

        <div class="form-group">
            <label for="email">Email Address *</label>
            <input type="email" id="email" name="email" required
                   value="<?= htmlspecialchars($_POST['email'] ?? '') ?>">
        </div>

        <div class="form-group">
            <label for="subject">Subject</label>
            <input type="text" id="subject" name="subject"
                   value="<?= htmlspecialchars($_POST['subject'] ?? '') ?>">
        </div>

        <div class="form-group">
            <label for="message">Message *</label>
            <textarea id="message" name="message" rows="6" required><?= htmlspecialchars($_POST['message'] ?? '') ?></textarea>
        </div>

        <button type="submit" class="btn">Send Message</button>
    </form>

    <div style="margin-top: 2rem; padding-top: 2rem; border-top: 1px solid #ddd;">
        <h3>Other Ways to Reach Us</h3>
        <p><strong>Email:</strong> contact@phpwebapp.com</p>
        <p><strong>Phone:</strong> +1 (555) 123-4567</p>
        <p><strong>Address:</strong> 123 Web Dev Street, Tech City, TC 12345</p>
        <p><strong>Included File:</strong> pages/contact.php</p>
    </div>
</div>
