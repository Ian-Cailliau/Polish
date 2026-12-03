#!/usr/bin/env python3
"""Encrypt the cleaned exercise data for the public repo (and decrypt it again for checks).

    EXK='the pass phrase' python3 tools/encrypt_exercises.py [data/exercises.json] [data/exercises.enc]
    python3 tools/encrypt_exercises.py --pass-file ~/exercises-passphrase.txt [IN] [OUT]
    python3 tools/encrypt_exercises.py --decrypt --pass-file F data/exercises.enc > /tmp/plain.json

The passphrase comes from $EXK, from --pass-file (first line), or from a prompt. It is never stored in the repo.
The app keeps it in the synced progress (S._exk, only in the private gist) and decrypts with WebCrypto.

File format (all integers big-endian), 38-byte header, then the AES-256-GCM ciphertext with its 16-byte tag appended
(the layout WebCrypto expects):
    0  4  magic  b'PLEX'
    4  1  format version (1)
    5  1  key derivation (1 = PBKDF2-HMAC-SHA256)
    6  4  PBKDF2 iterations (default 310 000; never below 200 000)
   10 16  salt (random)
   26 12  IV / nonce (random)
   38  …  ciphertext + tag
The whole header is the GCM additional data, so a changed header (fewer iterations, another salt) fails to decrypt.
The plaintext is the UTF-8 JSON of the cleaned data. The key is PBKDF2(normalised passphrase, salt, iterations, 32 bytes);
the passphrase is normalised the same way as in the app: NFC, lower case, any run of characters that are not letters or
digits becomes one space, trimmed ("Kot-Pies  Las" = "kot pies las")."""
import json, os, re, sys, struct, unicodedata
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

MAGIC, VERSION, KDF_PBKDF2 = b'PLEX', 1, 1
ITERATIONS, MIN_ITERATIONS = 310_000, 200_000
HEADER = struct.Struct('>4sBBI16s12s')   # 38 bytes


def norm_pass(p):
    p = unicodedata.normalize('NFC', p).lower()
    return ' '.join(w for w in re.split(r'[\W_]+', p) if w)


def derive(passphrase, salt, iterations):
    if iterations < MIN_ITERATIONS:
        raise ValueError(f'too few PBKDF2 iterations: {iterations}')
    return PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=iterations).derive(
        norm_pass(passphrase).encode('utf-8'))


def encrypt(plain: bytes, passphrase: str, iterations=ITERATIONS) -> bytes:
    if not norm_pass(passphrase):
        raise ValueError('empty passphrase')
    salt, iv = os.urandom(16), os.urandom(12)
    head = HEADER.pack(MAGIC, VERSION, KDF_PBKDF2, iterations, salt, iv)
    return head + AESGCM(derive(passphrase, salt, iterations)).encrypt(iv, plain, head)


def decrypt(blob: bytes, passphrase: str) -> bytes:
    if len(blob) < HEADER.size + 16:
        raise ValueError('file too short')
    magic, ver, kdf, it, salt, iv = HEADER.unpack(blob[:HEADER.size])
    if magic != MAGIC or ver != VERSION or kdf != KDF_PBKDF2:
        raise ValueError('not an exercise file of this version')
    return AESGCM(derive(passphrase, salt, it)).decrypt(iv, blob[HEADER.size:], blob[:HEADER.size])


def get_pass(args):
    if '--pass-file' in args:
        i = args.index('--pass-file')
        f = args[i + 1]
        del args[i:i + 2]
        return open(os.path.expanduser(f), encoding='utf-8').readline().strip()
    if os.environ.get('EXK'):
        return os.environ['EXK']
    import getpass
    return getpass.getpass('passphrase: ')


if __name__ == '__main__':
    args = sys.argv[1:]
    here = os.path.dirname(os.path.abspath(__file__))
    dec = '--decrypt' in args
    if dec:
        args.remove('--decrypt')
    pw = get_pass(args)
    if dec:
        src = args[0] if args else os.path.join(here, '..', 'data', 'exercises.enc')
        sys.stdout.write(decrypt(open(src, 'rb').read(), pw).decode('utf-8'))
        sys.exit(0)
    src = args[0] if args else os.path.join(here, '..', 'data', 'exercises.json')
    dst = args[1] if len(args) > 1 else os.path.join(here, '..', 'data', 'exercises.enc')
    raw = open(src, 'rb').read()
    data = json.loads(raw)                                   # must be JSON
    plain = json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    blob = encrypt(plain, pw)
    assert decrypt(blob, pw) == plain
    with open(dst, 'wb') as f:
        f.write(blob)
    n = len(data.get('exercises', [])) if isinstance(data, dict) else 0
    print(f'{n} exercises, {len(plain)} bytes -> {os.path.relpath(dst)} ({len(blob)} bytes, PBKDF2-SHA256 x {ITERATIONS})')
