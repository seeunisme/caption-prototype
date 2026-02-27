# Expected Behavior & Debugging Guide

## Overview

The Emotion-to-Caption prototype captures microphone input, transcribes speech in real-time, and maps audio/emotion metrics to dynamic caption styling.

## Expected Behavior

### Initial State
- **Start button**: Enabled (green/active)
- **Stop button**: Disabled (grayed out)
- **Analysis Tracks**: Show placeholder values (Valence, Arousal, Loudness, Rhythm at ~50%)
- **Caption Stage**: Shows "Speak to see captions…" with guide lines (Min 28px, Mid 46px, Max 64px)
- **Background**: Dark grid-like analytical pattern

### After Clicking "Start"
1. **Microphone Permission**: Browser prompts for mic access
   - **Chrome/Edge**: Permission dialog appears
   - **Firefox/Safari**: May require HTTPS or localhost
2. **AudioMeter**: Starts computing RMS from mic input
   - Loudness track updates in real-time (0–100%)
   - Caption font size responds to loudness (28px–64px range)
3. **SpeechToText**: Starts continuous recognition
   - Transcript appears in Caption Stage
   - Interim results show a blinking dot (·) marker
   - Final results remove the dot
4. **Mock Values**: Valence, Arousal, Rhythm drift with sine waves
   - Caption color changes (blue → warm)
   - Font weight changes (400–900)
   - Letter spacing changes

### While Listening
- **Loudness**: Increases when you speak, decreases when silent
- **Font Size**: Scales from 28px (silent) to 64px (loud)
- **Transcript**: Updates live with interim results (dot marker) → final results (no dot)
- **Auto-restart**: If SpeechRecognition ends unexpectedly, it restarts automatically

### After Clicking "Stop"
- **Microphone**: Released (all tracks stopped)
- **Animation Frame**: Cancelled (RMS computation stops)
- **Speech Recognition**: Stopped and aborted
- **State Reset**: Transcript cleared, RMS = 0, interim marker removed
- **Buttons**: Start enabled, Stop disabled

## Debugging Tips

### Microphone Permission Issues

**Problem**: No mic permission prompt or "NotAllowedError"

**Solutions**:
1. **HTTPS/Localhost Required**: 
   - Use `http://localhost:5173` (Vite default)
   - Or deploy to HTTPS (e.g., Vercel, Netlify)
   - Chrome blocks mic access on HTTP (except localhost)

2. **Browser Settings**:
   - Chrome: `chrome://settings/content/microphone`
   - Check if site is blocked
   - Clear site data and retry

3. **System Permissions**:
   - macOS: System Settings → Privacy & Security → Microphone
   - Windows: Settings → Privacy → Microphone
   - Ensure browser has mic access

4. **Multiple Tabs**: Only one tab can access mic at a time
   - Close other tabs using microphone
   - Refresh the page

### Speech Recognition Not Working

**Problem**: No transcript appears or "SpeechRecognition not supported"

**Solutions**:
1. **Browser Support**: 
   - ✅ Chrome/Edge: Full support
   - ⚠️ Firefox: Not supported (use Chrome)
   - ⚠️ Safari: Limited support (use Chrome)

2. **HTTPS Required**: 
   - Speech Recognition requires HTTPS (or localhost)
   - Check URL bar for secure connection

3. **Language Settings**:
   - Ensure `lang: 'en-US'` matches your speech
   - Check browser language settings

4. **Auto-restart Issues**:
   - If recognition stops repeatedly, check console for errors
   - Common: "no-speech" (normal, auto-restarts)
   - Error: "not-allowed" (mic permission denied)
   - Error: "aborted" (intentional stop, normal)

### RMS Always Zero

**Problem**: Loudness track stays at 0% even when speaking

**Solutions**:
1. **Check Mic Input**: 
   - Speak louder or move closer to mic
   - Check system mic volume settings

2. **Normalization Factor**: 
   - Current: `rms * 4` then clamp to 1
   - If too sensitive: reduce multiplier (e.g., `rms * 2`)
   - If not sensitive: increase multiplier (e.g., `rms * 6`)

3. **AnalyserNode Settings**:
   - `fftSize: 256` (good balance)
   - `smoothingTimeConstant: 0.2` (reduces jitter)
   - Check console for AudioContext errors

### Font Size Not Changing

**Problem**: Caption size stays fixed despite loudness changes

**Solutions**:
1. **Check RMS Value**: 
   - Add `console.log(rms)` in App.jsx to verify updates
   - Should see values 0–1 changing

2. **Mapper Function**: 
   - Verify `mapScoresToStyle` receives `loudness: rms`
   - Check fontSize calculation: `28 + loudness * 36` (px)

3. **CSS Transitions**: 
   - May cause slight delay (0.1s transition)
   - Remove transition temporarily to test

### Guide Lines Not Visible

**Problem**: Min/Mid/Max lines not showing in Caption Stage

**Solutions**:
1. **CSS Opacity**: 
   - Guide lines use `rgba(255, 255, 255, 0.15)` (subtle)
   - Increase opacity if needed: `rgba(255, 255, 255, 0.3)`

2. **Position Calculation**: 
   - Lines positioned at 28px, 46px, 64px relative to max
   - Check browser DevTools → Elements → Computed styles

### Interim Marker Not Showing

**Problem**: Dot (·) doesn't appear during interim results

**Solutions**:
1. **Check `isInterim` State**: 
   - Add `console.log(isInterim)` to verify updates
   - Should toggle true/false

2. **SpeechRecognition Events**: 
   - Verify `interimResults: true` is set
   - Check `event.results[i].isFinal` logic in SpeechToText

3. **CSS Animation**: 
   - Marker uses `blink` animation
   - Check if CSS is loaded correctly

## Common Console Errors

### "NotAllowedError"
- **Cause**: Mic permission denied
- **Fix**: Grant permission in browser/system settings

### "SpeechRecognition not supported"
- **Cause**: Using unsupported browser
- **Fix**: Use Chrome or Edge

### "Failed to start recognition"
- **Cause**: Recognition already running or mic unavailable
- **Fix**: Check if mic is in use by another app

### "AudioContext was not allowed to start"
- **Cause**: Browser autoplay policy (user interaction required)
- **Fix**: Click "Start" button (already implemented)

## Performance Tips

1. **Animation Frame**: RMS computed at ~60fps (requestAnimationFrame)
   - Monitor CPU usage if laggy
   - Consider throttling to 30fps if needed

2. **Speech Recognition**: Continuous mode uses resources
   - Auto-restart may cause brief pauses
   - Normal behavior, not a bug

3. **State Updates**: Multiple setState calls per frame
   - React batches updates automatically
   - No performance issues expected

## Testing Checklist

- [ ] Start button requests mic permission
- [ ] Stop button releases mic and resets state
- [ ] Loudness track updates when speaking
- [ ] Caption font size scales 28px–64px with loudness
- [ ] Transcript appears in real-time
- [ ] Interim marker (·) shows during recognition
- [ ] Guide lines visible (Min/Mid/Max)
- [ ] Mock values (Valence/Arousal/Rhythm) update smoothly
- [ ] Caption color changes with Valence
- [ ] Font weight changes with Arousal (400–900)
- [ ] Letter spacing changes with Rhythm
- [ ] Dark grid background visible
- [ ] Works on localhost (Chrome)
- [ ] Auto-restart works if recognition ends

## Browser Compatibility

| Feature | Chrome | Edge | Firefox | Safari |
|---------|--------|------|---------|--------|
| Web Audio API | ✅ | ✅ | ✅ | ✅ |
| Speech Recognition | ✅ | ✅ | ❌ | ⚠️ |
| getUserMedia | ✅ | ✅ | ✅ | ✅ |
| Inter Variable Font | ✅ | ✅ | ✅ | ✅ |

**Recommended**: Use Chrome for full feature support.
