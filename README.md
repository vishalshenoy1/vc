# PanoForge — 360° Virtual Tour Creator

PanoForge is a browser-based virtual tour creator for high-resolution equirectangular 360° panoramic images. It focuses on a fast drag-and-drop workflow, lossless source-image handling, smooth scene navigation, and fully offline HTML export.

## Highlights

- **Lossless imports and exports:** source image `File`/`Blob` objects are retained and exported as original bytes encoded into the offline HTML package. The app does not resize, transcode, or recompress panoramas.
- **Drag-and-drop authoring:** drop multiple JPG, PNG, WebP, or AVIF panoramas, reorder scenes, and click directly in the viewer to place hotspots.
- **Smooth navigation:** scene-link hotspots support cross-fade, zoom-through, or instant transitions.
- **Interactive tour tools:** add scene links, media links, narration/audio, info cards, floor-plan pins, map pins, and custom actions.
- **Offline HTML export:** generated tours are self-contained, mobile-friendly HTML files that can be opened without a server or network connection.
- **Cloud publishing workflow:** export once and publish the offline package to static hosting, S3-compatible buckets, WebDAV, or FTP/SFTP handoff destinations.
- **Desktop, mobile, and WebXR:** the authoring UI is responsive, exported tours include mobile controls, and the viewer exposes WebXR/VR entry with a stereo fallback.

## Development

```bash
npm start
```

Open <http://localhost:5173>.

## Checks

```bash
npm test
npm run build
```
