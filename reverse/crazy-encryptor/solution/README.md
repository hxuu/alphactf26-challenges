# Crazy Encryptor: private solution

## Handout

- `dist/crazy_encryptor`: stripped, statically linked 64-bit ELF built from C++.
- `dist/enc_flag.txt`: the encrypted flag as lowercase hex.

## Intended solve

1. Identify the binary and look for readable constants.

   ```bash
   file dist/crazy_encryptor
   strings -n 8 dist/crazy_encryptor
   ```

   `strings` shows the 16-byte ASCII key `Sup3rS3cretK3y!!`.

2. Open the binary in Ghidra, Binary Ninja, or `objdump`. The encryption routine starts with a 256-byte table beginning `63 7c 77 7b f2 6b 6f c5`. That is the standard AES S-box. The key schedule, the 10 rounds, and the `SubBytes`, `ShiftRows`, and `MixColumns` steps identify AES-128.

3. The program pads the input with PKCS#7, encrypts every 16-byte block independently, and prints the ciphertext as hex. There is no IV, so the mode is ECB.

4. Decrypt `dist/enc_flag.txt` with the recovered key. Any online AES decryptor or a short script works. With OpenSSL:

   ```bash
   xxd -r -p dist/enc_flag.txt | openssl enc -d -aes-128-ecb -K 53757033725333637265744b33792121
   ```

   In CyberChef, use `From Hex` followed by `AES Decrypt` with mode ECB and key `Sup3rS3cretK3y!!`.

   Or run the included solver:

   ```bash
   python3 solution/solve.py
   ```

Expected output:

```text
Alphactf{simple_and_sweet}
```

## Rebuilding the handout

```bash
./solution/src/build.sh
```

The script compiles `solution/src/main.cpp` to `dist/crazy_encryptor` and regenerates `dist/enc_flag.txt` from the private `flag.txt`.

## Smoke test

Run the binary on a known string and compare its output with OpenSSL. Both commands must print the same hex value:

```bash
./dist/crazy_encryptor 'hello'
printf %s 'hello' | openssl enc -aes-128-ecb -K 53757033725333637265744b33792121 -nosalt | xxd -p -c 200
```
