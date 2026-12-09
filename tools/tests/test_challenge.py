import importlib.util
from importlib.metadata import version, PackageNotFoundError
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
import yaml

MODULE_PATH = Path(__file__).resolve().parents[1] / 'challenge.py'
spec = importlib.util.spec_from_file_location('compiler', MODULE_PATH)
compiler = importlib.util.module_from_spec(spec)
spec.loader.exec_module(compiler)
ORIG = compiler.ROOT

class Tests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        compiler.ROOT=Path(self.temp.name)
        compiler.INFRA=None
        (compiler.ROOT/'tools').mkdir()
        shutil.copy(ORIG/'tools/infra.yaml',compiler.ROOT/'tools/infra.yaml')
        self.addCleanup(self.restore)
    def restore(self):
        compiler.ROOT=ORIG; compiler.INFRA=None
    def make(self,kind,path=None):
        path=path or f'web/{kind}'
        p=compiler.ROOT/path
        shutil.copytree(ORIG/'templates'/kind,p)
        cfg=yaml.safe_load((p/'challenge.yaml').read_text()); cfg['flag']='Alphactf{test_only}'
        self.write(p,cfg)
        if kind=='shared-udp':
            compiler.infra()['udp_allocations']['-'.join(path.split('/'))]={'internal':27015,'external':19999}
        return p,cfg
    def write(self,p,c):
        (p/'challenge.yaml').write_text(yaml.safe_dump(c,sort_keys=False))
    def test_all_templates(self):
        for kind in compiler.KINDS:
            with self.subTest(kind=kind):
                p,c=self.make(kind)
                d=compiler.compile_config(p)
                self.assertTrue(d['challenges'][0]['hidden'])
                self.assertEqual(yaml.safe_load(compiler.render(p)),d)
                self.assertEqual(compiler.render(p),compiler.render(p))
                if kind in ('static','attachments'):
                    self.assertNotIn('deployment',d); continue
                if kind.startswith('instanced'):
                    self.assertNotIn('kubernetesInlineManifests',d['deployment'])
                    self.assertEqual(d['challenges'][0]['instancerConfig']['config']['pods'][0]['egress'],False)
                else:
                    manifest = d['deployment']['kubernetesInlineManifests'][0]
                    self.assertEqual(manifest['clusterName'], compiler.infra()['cluster'])
                    self.assertEqual(manifest['documents'][0]['metadata']['namespace'], compiler.infra()['namespace'])
                local=compiler.compose_config(p)
                self.assertEqual(local['services']['app']['environment']['FLAG'],'Alphactf{local_test}')
                self.assertNotIn('Alphactf{test_only}',yaml.safe_dump(local))
                self.assertTrue(local['services']['app']['ports'][0].startswith('127.0.0.1:'))
                self.assertTrue(local['services']['app']['read_only'])
                if kind=='instanced-web-multi':
                    self.assertEqual(len(d['deployment']['images']),2)
                    self.assertEqual(len(d['challenges'][0]['instancerConfig']['expose']),1)
                    self.assertEqual(local['services']['backend']['network_mode'],'service:app')
                    self.assertNotIn('ports',local['services']['backend'])
                if kind=='shared-udp':
                    self.assertIn('19999',d['challenges'][0]['description'])
    def test_shared_web_egress(self):
        p,c=self.make('shared-web'); c['egress']=True; self.write(p,c)
        d=compiler.compile_config(p)
        docs=d['deployment']['kubernetesInlineManifests'][0]['documents']
        kinds=[(x['kind'],x['metadata']['name']) for x in docs]
        self.assertIn(('NetworkPolicy','web-shared-web-allow-egress'), kinds)
        pol=[x for x in docs if x['kind']=='NetworkPolicy' and x['metadata']['name']=='web-shared-web-allow-egress'][0]
        self.assertEqual(pol['spec']['policyTypes'],['Egress'])
        self.assertEqual(pol['spec']['podSelector'],{'matchLabels':{'app':'web-shared-web'}})
        egress=pol['spec']['egress']
        self.assertEqual(egress[0]['to'][0]['ipBlock']['cidr'],'0.0.0.0/0')
        self.assertIn('10.0.0.0/8', egress[0]['to'][0]['ipBlock']['except'])
        self.assertEqual(egress[1]['ports'][0],{'protocol':'UDP','port':53})
        # default stays off
        p2,c2=self.make('shared-pwn', path='pwn/no-egress')
        d2=compiler.compile_config(p2)
        docs2=d2['deployment']['kubernetesInlineManifests'][0]['documents']
        self.assertFalse(any(x['kind']=='NetworkPolicy' for x in docs2))
        # instanced uses instancerConfig egress field
        p3,c3=self.make('instanced-web', path='web/inst-egress'); c3['egress']=True; self.write(p3,c3)
        d3=compiler.compile_config(p3)
        self.assertEqual(d3['challenges'][0]['instancerConfig']['config']['pods'][0]['egress'], True)
        p4,c4=self.make('instanced-pwn', path='pwn/inst-no-egress')
        d4=compiler.compile_config(p4)
        self.assertEqual(d4['challenges'][0]['instancerConfig']['config']['pods'][0]['egress'], False)
    def test_egress_validation(self):
        p,c=self.make('shared-web'); c['egress']='yes'; self.write(p,c)
        with self.assertRaisesRegex(ValueError,'egress must be boolean'): compiler.compile_config(p)

    def test_web_exposure(self):
        for kind in ('instanced-web','instanced-web-multi','shared-web','shared-web-bot'):
            with self.subTest(kind=kind):
                p,c=self.make(kind)
                default=compiler.compile_config(p)
                c['exposure']='tcp-ssl'; self.write(p,c)
                changed=compiler.compile_config(p)
                ch=changed['challenges'][0]
                if kind.startswith('instanced'):
                    self.assertEqual(ch['instancerConfig']['expose'][0]['kind'],'tcp-ssl')
                    self.assertEqual(default['challenges'][0]['instancerConfig']['config'],ch['instancerConfig']['config'])
                    self.assertIn('HTTPS',ch['description'])
                else:
                    docs=changed['deployment']['kubernetesInlineManifests'][0]['documents']
                    self.assertEqual(docs[-1]['kind'],'IngressRouteTCP')
                    self.assertEqual(docs[-1]['spec']['entryPoints'], [compiler.infra()['tcp_entrypoint']])
                    self.assertFalse(docs[-1]['spec']['tls']['passthrough'])
                    self.assertEqual(ch['endpoints'][0]['type'],'https')
                    self.assertEqual(ch['endpoints'][0]['port'], compiler.infra()['tcp_ssl_port'])
                self.assertEqual(changed['deployment']['images'],default['deployment']['images'])
                self.assertEqual(compiler.compose_config(p)['services']['app']['ports'][0],'127.0.0.1:8080:8080/tcp')
    def test_invalid_exposure(self):
        for kind,value in [('static','tcp-ssl'),('instanced-pwn','https'),('instanced-web','raw-tcp')]:
            p,c=self.make(kind); c['exposure']=value; self.write(p,c)
            with self.assertRaises(ValueError): compiler.compile_config(p)
    def test_native_schema_when_installed(self):
        try: installed=version('konata')
        except PackageNotFoundError: self.skipTest('Konata wheel unavailable; run in CI')
        self.assertEqual(installed,'0.0.33')
        for kind in compiler.KINDS:
            with self.subTest(kind=kind):
                p,_=self.make(kind)
                compiler.validate_native(compiler.compile_config(p))
                if 'web' in kind:
                    c=yaml.safe_load((p/'challenge.yaml').read_text()); c['exposure']='tcp-ssl'; self.write(p,c)
                    compiler.validate_native(compiler.compile_config(p))
    def test_duplicate_yaml(self):
        p,_=self.make('static'); (p/'challenge.yaml').write_text('type: static\ntype: attachments\n')
        with self.assertRaisesRegex(ValueError,'Duplicate'): compiler.compile_config(p)
    def test_flag_leak(self):
        p,c=self.make('attachments'); (p/'dist/message.txt').write_text(c['flag'])
        with self.assertRaisesRegex(ValueError,'Literal flag'): compiler.compile_config(p)
    def test_symlink_handout(self):
        p,c=self.make('attachments'); (p/'flag.txt').write_text('secret'); (p/'dist/symlink').symlink_to(p/'flag.txt'); c['attachments']=['dist/symlink']; self.write(p,c)
        with self.assertRaises(ValueError): compiler.compile_config(p)
    def test_udp_requires_allocation(self):
        p,c=self.make('shared-udp'); compiler.infra()['udp_allocations'].clear()
        with self.assertRaisesRegex(ValueError,'assign UDP'): compiler.compile_config(p)
        self.assertIn('27015/udp',compiler.compose_config(p)['services']['app']['ports'][0])
    def test_resource_bounds(self):
        p,c=self.make('shared-web'); c['resources']={'requests':{'cpu':'1','memory':'32Mi'},'limits':{'cpu':'25m','memory':'128Mi'}}; self.write(p,c)
        with self.assertRaisesRegex(ValueError,'request must'): compiler.compile_config(p)
    def test_release(self):
        p,c=self.make('static'); c.update(hidden=False,release_time='2027-01-01T00:00:00Z'); self.write(p,c)
        self.assertEqual(compiler.compile_config(p)['challenges'][0]['releaseTime'],c['release_time'])
        p,c=self.make('shared-web'); c.update(hidden=False,release_time='2027-01-01T00:00:00Z'); self.write(p,c)
        with self.assertRaisesRegex(ValueError,'network gating'): compiler.compile_config(p)
    def test_flag_file(self):
        p,c=self.make('static'); del c['flag']; c['flag_file']='flag.txt'; (p/'flag.txt').write_text('Alphactf{file_flag}\n'); self.write(p,c)
        self.assertEqual(compiler.compile_config(p)['challenges'][0]['flags']['rctf'],{'file':'flag.txt'})
    def test_reject_jinja(self):
        p,c=self.make('static'); c['description']='{{ secrets }}'; self.write(p,c)
        with self.assertRaisesRegex(ValueError,'Jinja'): compiler.compile_config(p)
    def test_placeholder(self):
        p,c=self.make('instanced-web'); c['flag']='Alphactf{CHANGE_ME}'; self.write(p,c)
        with self.assertRaisesRegex(ValueError,'placeholder'): compiler.compile_config(p)
        self.assertEqual(compiler.compose_config(p)['services']['app']['environment']['FLAG'],'Alphactf{local_test}')
    def test_precompressed(self):
        p,c=self.make('attachments'); c.pop('attachments'); (p/'dist/handout.zip').write_bytes(b'archive fixture'); c['precompressed']=['dist/handout.zip']; self.write(p,c)
        self.assertEqual(compiler.compile_config(p)['challenges'][0]['attachments']['preCompressed'],c['precompressed'])

    def test_konata_resolves_literal_attachment_names(self):
        try:
            from kona.core.provide import resolve_source_paths
        except ImportError:
            self.skipTest('Konata wheel unavailable; run in CI')
        path, config = self.make('attachments')
        literal = path / 'dist/lesson[1].txt'
        literal.write_text('Intended handout')
        (path / 'dist/lesson1.txt').write_text('Different file')
        config['attachments'] = [literal.relative_to(path).as_posix()]
        self.write(path, config)
        generated = yaml.safe_load(compiler.render(path))
        patterns = generated['challenges'][0]['attachments']['files']
        self.assertEqual(resolve_source_paths(path, patterns), [literal])

    def test_repository_check_detects_infrastructure_drift(self):
        root = compiler.ROOT
        shutil.copy(MODULE_PATH, root / 'tools/challenge.py')
        shutil.copy(ORIG / 'kona.yaml', root / 'kona.yaml')
        command = [sys.executable, 'tools/challenge.py', 'check']
        result = subprocess.run(command, cwd=root, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        config = yaml.safe_load((root / 'kona.yaml').read_text())
        config['kv']['https_port'] = '443'
        (root / 'kona.yaml').write_text(yaml.safe_dump(config))
        result = subprocess.run(command, cwd=root, capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('https_port', result.stderr)

    def test_repository_check_rejects_deployable_template(self):
        root = compiler.ROOT
        shutil.copy(MODULE_PATH, root / 'tools/challenge.py')
        shutil.copy(ORIG / 'kona.yaml', root / 'kona.yaml')
        template = root / 'templates/static'
        template.mkdir(parents=True)
        (template / 'kona.yml').write_text('{}\n')
        result = subprocess.run(
            [sys.executable, 'tools/challenge.py', 'check'],
            cwd=root, capture_output=True, text=True,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('templates/static/kona.yml', result.stderr)

    def test_repository_check_preserves_path_challenge_ids(self):
        root = compiler.ROOT
        shutil.copy(MODULE_PATH, root / 'tools/challenge.py')
        config = yaml.safe_load((ORIG / 'kona.yaml').read_text())
        config['challenge_id_format'] = 'name'
        (root / 'kona.yaml').write_text(yaml.safe_dump(config))
        result = subprocess.run(
            [sys.executable, 'tools/challenge.py', 'check'],
            cwd=root, capture_output=True, text=True,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('challenge_id_format', result.stderr)

    def test_targeted_check_validates_native_konata(self):
        try:
            version('konata')
        except PackageNotFoundError:
            self.skipTest('Konata wheel unavailable; run in CI')
        root = compiler.ROOT
        shutil.copy(MODULE_PATH, root / 'tools/challenge.py')
        path, _ = self.make('static', 'misc/native-test')
        native = path / 'kona.yaml'
        native.write_text(yaml.safe_dump(compiler.compile_config(path)))
        (path / 'challenge.yaml').unlink()
        command = [
            sys.executable, 'tools/challenge.py', 'check', 'misc/native-test', '--konata',
        ]
        result = subprocess.run(command, cwd=root, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        native.write_text('challenges: invalid\n')
        result = subprocess.run(command, cwd=root, capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Konata schema validation failed', result.stderr)

if __name__=='__main__': unittest.main()
