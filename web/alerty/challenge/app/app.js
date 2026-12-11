const express = require('express');
const { engine } = require('express-handlebars');
const fetch = require('node-fetch').default || require('node-fetch');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.engine(
    'handlebars',
    engine({
        defaultLayout: 'main',
        runtimeOptions: {
            allowProtoPropertiesByDefault: true,
            allowProtoMethodsByDefault: true,
        },
    })
);
app.set('view engine', 'handlebars');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const AlertProto = {
    toString() {
        return `[${this.severity}] ${this.title}: ${this.message}`;
    },
};

function deepMerge(target, source) {
    for (const key of Object.keys(source)) {
        if (typeof source[key] === 'object' && source[key] !== null) {
            if (!target[key]) target[key] = {};
            deepMerge(target[key], source[key]);
        } else {
            target[key] = source[key];
        }
    }
    return target;
}

app.get('/', (req, res) => {
    res.render('home');
});

app.post('/alert', async (req, res) => {
    const { title, message, severity, webhookUrl } = req.body;

    if (!title || !message || !severity || !webhookUrl) {
        return res.status(400).render('home', {
            error: 'All fields (title, message, severity, webhookUrl) are required.',
        });
    }

    const alert = Object.create(AlertProto);
    deepMerge(alert, req.body);
    alert.createdAt = new Date().toISOString();

    const payload = new URLSearchParams();
    payload.append('content', alert.toString());

    try {
        await fetch(webhookUrl, {
            method: 'POST',
            body: payload
        });
    } catch (err) {
        console.error('Discord webhook error:', err.message);
        return res.render('home', {
            error: `Discord delivery failed: ${err.message}`,
        });
    }

    res.render('home', { success: 'Alert sent to Discord webhook, check it!' });
});

app.listen(PORT, () => {
    console.log(`Alerty running on http://localhost:${PORT}`);
});
