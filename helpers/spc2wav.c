/* spc2wav: renders a Super Nintendo SPC music file to a WAV file, for the Local player (Soranix
   converts it on to MP3 with Windows' own encoder, like WMA). The sound chip is emulated by
   blargg's snes_spc 0.9.0 (helpers/snes_spc, LGPL 2.1), the core Game_Music_Emu uses too.

   spc2wav <in.spc> <out.wav> <length ms> <fade ms>
   The length and fade come from the file's ID666 tag (read by Soranix); the song fades out over
   the last <fade ms>. Paths are Unicode (wmain).

   Build (MinGW-w64): see build-spc2wav.cmd */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>
#include "snes_spc/spc.h"
#include "snes_spc/SPC_Filter.h"

static void put16(FILE* f, unsigned v) { fputc(v & 255, f); fputc((v >> 8) & 255, f); }
static void put32(FILE* f, unsigned long v) { put16(f, v & 0xFFFF); put16(f, (v >> 16) & 0xFFFF); }

int wmain(int argc, wchar_t** argv)
{
	if (argc < 5) { fputs("usage: spc2wav in.spc out.wav length_ms fade_ms\n", stderr); return 2; }
	long len_ms = wcstol(argv[3], NULL, 10), fade_ms = wcstol(argv[4], NULL, 10);
	if (len_ms < 1000) len_ms = 1000;
	if (len_ms > 30L * 60000) len_ms = 30L * 60000;          /* (at most half an hour) */
	if (fade_ms < 0) fade_ms = 0;
	if (fade_ms > 60000) fade_ms = 60000;

	FILE* in = _wfopen(argv[1], L"rb");
	if (!in) { fputs("cannot open the SPC file\n", stderr); return 1; }
	fseek(in, 0, SEEK_END); long size = ftell(in); fseek(in, 0, SEEK_SET);
	if (size < 0x10200 || size > 1 << 20) { fclose(in); fputs("not an SPC file\n", stderr); return 1; }
	unsigned char* data = (unsigned char*) malloc(size);
	if (!data || fread(data, 1, size, in) != (size_t) size) { fclose(in); fputs("cannot read the SPC file\n", stderr); return 1; }
	fclose(in);

	SNES_SPC* spc = spc_new();
	SPC_Filter* filter = spc_filter_new();
	if (!spc || !filter) { fputs("out of memory\n", stderr); return 1; }
	spc_err_t err = spc_load_spc(spc, data, size);
	free(data);
	if (err) { fprintf(stderr, "not a playable SPC file (%s)\n", err); return 1; }
	spc_clear_echo(spc);          /* (most SPC files have garbage in the echo buffer) */
	spc_filter_clear(filter);

	FILE* out = _wfopen(argv[2], L"wb");
	if (!out) { fputs("cannot write the WAV file\n", stderr); return 1; }
	const long rate = spc_sample_rate;      /* 32000 Hz, stereo, 16 bit */
	const unsigned long frames = (unsigned long) ((len_ms + fade_ms) * (rate / 1000)),
		fade_from = (unsigned long) (len_ms * (rate / 1000)), fade_len = frames - fade_from;
	const unsigned long bytes = frames * 4;
	fwrite("RIFF", 1, 4, out); put32(out, 36 + bytes); fwrite("WAVEfmt ", 1, 8, out);
	put32(out, 16); put16(out, 1); put16(out, 2); put32(out, rate); put32(out, rate * 4); put16(out, 4); put16(out, 16);
	fwrite("data", 1, 4, out); put32(out, bytes);

	enum { BUF = 4096 };              /* samples (2 per frame) */
	short buf[BUF];
	unsigned long done = 0;
	while (done < frames) {
		unsigned long n = frames - done; if (n > BUF / 2) n = BUF / 2;
		if ((err = spc_play(spc, BUF, buf)) != 0) { fprintf(stderr, "emulation error (%s)\n", err); fclose(out); return 1; }
		spc_filter_run(filter, buf, BUF);
		for (unsigned long i = 0; i < n; i++) {
			unsigned long f = done + i;
			if (f >= fade_from && fade_len) {          /* the fade out at the end */
				long g = (long) (((unsigned long long) (frames - f) << 15) / fade_len);
				buf[i * 2] = (short) ((buf[i * 2] * g) >> 15); buf[i * 2 + 1] = (short) ((buf[i * 2 + 1] * g) >> 15);
			}
		}
		fwrite(buf, 4, n, out);   /* (little-endian PC) */
		done += n;
	}
	if (fclose(out) != 0) { fputs("cannot write the WAV file\n", stderr); return 1; }
	spc_filter_delete(filter);
	spc_delete(spc);
	return 0;
}
