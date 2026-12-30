# air-guitar

An electric guitar you play in the browser with your hands, tracked by webcam.
One hand picks chords, the other strums. Includes clean, punk, crunch and lead
tones, a solo mode, and an auto-play mode with follow-along guides.

**[Play it in your browser](https://dr-cath.github.io/air-guitar/)** (desktop Chrome or Edge recommended)

## Run it locally

The camera and audio need a local web server (opening the file directly won't work):

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Files

- `app.js`: hand tracking, drawing, controls
- `gestures.js`: which hand shape plays which chord
- `song.js`: auto-play songs and chord shapes
- `audio.js`, `guitar-worklet.js`: amp tones and string synthesis
- `vendor/`: [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) and its hand landmarker model (Apache 2.0)

## License

The code is released under the [MIT License](LICENSE). Two things are not covered by it:

- `vendor/` is MediaPipe, under Apache 2.0.
- The songs referenced in `song.js` belong to their respective writers and publishers.
