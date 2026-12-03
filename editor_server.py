"""Serve the presentation locally and save changes to its portable configuration."""

import argparse
import copy
import json
import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent
CONFIG = ROOT / 'presentation.json'
CONFIG_ROUTE = '/presentation.json'
CONFIG_LOCK = Lock()
MAX_REQUEST_BYTES = 4 * 1024 * 1024
ACT_SECTIONS = {'scene': dict, 'textLayout': list, 'props': dict}
SECTIONS = {'scene': dict, 'textLayout': list, 'acts': dict}
ACT_ID_RE = re.compile(r'^[A-Za-z0-9_-]{1,32}$')


def validate_act_sections(act_id, act_sections):
    if not isinstance(act_id, str) or not ACT_ID_RE.fullmatch(act_id):
        raise ValueError(f'Invalid act id: {act_id}')
    if not isinstance(act_sections, dict):
        raise ValueError(f'Expected an object of sections for act: {act_id}')
    for key, value in act_sections.items():
        if key not in ACT_SECTIONS or not isinstance(value, ACT_SECTIONS[key]):
            raise ValueError(f'Invalid section "{key}" in act "{act_id}"')


def validate_sections(sections):
    if not isinstance(sections, dict):
        raise ValueError('Expected an object of configuration sections')
    for key, value in sections.items():
        if key not in SECTIONS or not isinstance(value, SECTIONS[key]):
            raise ValueError(f'Invalid configuration section: {key}')
        if key == 'acts':
            for act_id, act_sections in value.items():
                validate_act_sections(act_id, act_sections)


def extract_acts(section_map):
    acts = {}
    if isinstance(section_map.get('acts'), dict):
        for act_id, act_sections in section_map['acts'].items():
            acts[act_id] = copy.deepcopy(act_sections)
    # Backwards-compatible migration: legacy top-level scene/textLayout map to Act "1"
    for legacy_key in ('scene', 'textLayout'):
        if legacy_key in section_map:
            acts.setdefault('1', {}).setdefault(legacy_key, copy.deepcopy(section_map[legacy_key]))
    return acts


def read_config():
    try:
        config = json.loads(CONFIG.read_text(encoding='utf-8-sig'))
    except FileNotFoundError:
        return {'version': 1, 'acts': {}}
    if not isinstance(config, dict) or config.get('version') != 1:
        raise ValueError('Unsupported presentation.json version')
    validate_sections({key: config[key] for key in SECTIONS if key in config})
    normalized = {'version': 1, 'acts': extract_acts(config)}
    if isinstance(config.get('revision'), str):
        normalized['revision'] = config['revision']
    return normalized


def merge_config(current, defaults, changes):
    merged_acts = extract_acts(current)
    default_acts = extract_acts(defaults)
    change_acts = extract_acts(changes)

    for act_id, act_sections in default_acts.items():
        target = merged_acts.setdefault(act_id, {})
        for key, value in act_sections.items():
            if key not in target:
                target[key] = copy.deepcopy(value)

    for act_id, act_sections in change_acts.items():
        target = merged_acts.setdefault(act_id, {})
        for key, value in act_sections.items():
            target[key] = copy.deepcopy(value)

    updated = {'version': 1, 'acts': merged_acts}
    if isinstance(current.get('revision'), str):
        updated['revision'] = current['revision']
    return updated


def write_config(config):
    temporary_path = None
    try:
        with NamedTemporaryFile(
            mode='w', encoding='utf-8', newline='\n', dir=CONFIG.parent,
            prefix='.presentation-', suffix='.tmp', delete=False,
        ) as temporary_file:
            temporary_path = Path(temporary_file.name)
            json.dump(config, temporary_file, ensure_ascii=False, indent=2, allow_nan=False)
            temporary_file.write('\n')
        temporary_path.replace(CONFIG)
    finally:
        if temporary_path is not None:
            temporary_path.unlink(missing_ok=True)


class EditorHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        if urlsplit(self.path).path != CONFIG_ROUTE:
            self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def respond_json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Lusory-Editor', 'writable')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if urlsplit(self.path).path != CONFIG_ROUTE:
            super().do_GET()
            return
        try:
            with CONFIG_LOCK:
                config = read_config()
        except (OSError, ValueError) as error:
            self.respond_json(500, {'error': str(error)})
            return
        self.respond_json(200, config)

    def do_POST(self):
        if urlsplit(self.path).path != CONFIG_ROUTE:
            self.send_error(404)
            return

        port = self.server.server_port
        local_hosts = {f'127.0.0.1:{port}', f'localhost:{port}'}
        host = self.headers.get('Host', '').lower()
        origin = self.headers.get('Origin')
        if host not in local_hosts or (origin is not None and origin != f'http://{host}'):
            self.respond_json(403, {'error': 'Configuration writes require the local editor origin'})
            return
        if self.headers.get_content_type() != 'application/json':
            self.respond_json(415, {'error': 'Expected application/json'})
            return

        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= MAX_REQUEST_BYTES:
                raise ValueError('Invalid configuration request size')
            request = json.loads(self.rfile.read(length))
            if not isinstance(request, dict):
                raise ValueError('Expected a configuration object')
            revision = request.get('revision')
            if not isinstance(revision, str) or not re.fullmatch(r'[0-9a-f-]{36}', revision):
                raise ValueError('Invalid configuration revision')
            defaults = request.get('defaults', {})
            changes = request.get('changes', {})
            validate_sections(defaults)
            validate_sections(changes)
        except (ValueError, UnicodeError) as error:
            self.respond_json(400, {'error': str(error)})
            return

        try:
            with CONFIG_LOCK:
                current = read_config()
                updated = merge_config(current, defaults, changes)
                if updated != current:
                    updated['revision'] = revision
                    write_config(updated)
        except (OSError, ValueError) as error:
            self.respond_json(500, {'error': str(error)})
            return
        self.respond_json(200, {'version': 1, 'revision': updated.get('revision')})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8080)
    args = parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1', args.port), EditorHandler) as server:
        print(f'Local presentation editor at http://127.0.0.1:{server.server_port}/', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
