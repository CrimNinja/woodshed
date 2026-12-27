# Woodshed

A desktop guitar teacher for Windows and macOS. Paste a chord chart, tab or sheet music and it shows you how to play it on a 3D guitar, plays it for you, then listens through your microphone while you learn it.

## What it does

- **Reads music.** Chords over lyrics, ChordPro, tab, ABC, note names, MusicXML, Guitar Pro, PDFs, and pictures of printed sheet music, tab or chord sheets. Paste, drop or open a file.
- **Shows it.** A 3D guitar with a fretting hand, from your own point of view, facing you, or close up. Finger colours match across the neck, tab, notes and chord diagrams.
- **Teaches it.** *Watch* plays the song, *Step by step* waits until you play each note right, and *Play along* marks your notes and timing, then offers to loop the bars that went wrong.
- **Tunes your guitar.** It shows which peg to turn and which way, in standard and other tunings.
- **Starts from zero.** Eleven short lessons, a chord library that checks each string, and a one-minute chord change drill.

Everything runs on your computer. Sound is analysed as it arrives and is never saved or sent, and the app blocks web requests.

## Limits

- Pictures need to be printed music, reasonably straight and sharp. Handwriting isn't supported.
- Repeats in pictures of sheet music aren't expanded.
- Use headphones when playing along, so the microphone only hears your guitar.

## Development

Needs Node 24 or later.

    npm install
    npm run dev        # run with live reload
    npm test
    npm run dist:win   # installer and portable app in release/
    npm run dist:mac   # disk images in release/, must be run on a Mac

The Mac build makes two disk images: `arm64` for Apple Silicon and `x64` for Intel. `npm run check:mac` then checks the signature of the app for your Mac and that it opens.

The builds aren't signed with a paid certificate, so Windows and macOS will warn the first time you open one. On a Mac, try to open it once, then choose *Open Anyway* in System Settings, Privacy & Security.

`src/core` holds the music logic (chords, arranging, listening, judging) and has no browser dependencies. `src/import` reads files and pictures, `src/audio` handles sound, `src/stage` draws the guitar, and `src/screens` holds the interface.

## Licence

MIT
