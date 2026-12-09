from flask import Flask, request, render_template, redirect, url_for, flash, jsonify, Response
import secrets
import uuid
import os
from datetime import datetime

app = Flask(__name__)
app.secret_key = os.environ.get('SECRET_KEY') or secrets.token_hex(32)

NOTES_DIR = os.environ.get('NOTES_DIR', '/app/notes')
if not os.path.exists(NOTES_DIR):
    os.makedirs(NOTES_DIR)

def save_note(note_id, content):
    file_path = os.path.join(NOTES_DIR, f"{note_id}")
    with open(file_path, 'w') as f:
        f.write(content)

    return file_path

def load_note(note_id):
    file_path = os.path.join(NOTES_DIR, f"{note_id}")
    if os.path.exists(file_path):
        with open(file_path, 'r') as f:
            content = f.read()

        return {
            'id': note_id,
            'title': f"Note {note_id[:8]}",
            'content': content
        }
    return None


@app.route('/')
def index():
    return render_template('index.html')

@app.route('/create', methods=['GET', 'POST'])
def create_note():
    if request.method == 'POST':
        content = request.form.get('content', '').strip()

        if not content:
            flash('Content is required!', 'error')
            return render_template('create.html')

        note_id = str(uuid.uuid4())

        try:
            save_note(note_id, content)  # No title needed
            flash(f'Note created successfully! ID: {note_id}', 'success')
            return redirect(url_for('view_note', note_id=note_id))
        except Exception as e:
            flash(f'Error saving note: {str(e)}', 'error')
            return render_template('create.html')

    return render_template('create.html')

@app.route('/note')
def view_note():
    """View a specific note by UUID"""
    note_id = request.args.get('note_id')
    note = load_note(note_id)
    if not note:
        flash('Note not found!', 'error')
        return redirect(url_for('index'))

    fmt = request.args.get('format', 'html')
    if fmt == 'raw':
        return Response(note['content'], mimetype='text/plain')

    return render_template('view.html', note=note)


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=int(os.environ.get('PORT', '5000')))
