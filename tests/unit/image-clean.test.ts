import { describe, expect, it } from "vitest";
import { cleanImage } from "@/lib/image-clean";

// 8×8 pictures as a phone (or someone hiding something) would send them: EXIF
// with orientation 6, camera "Cam" and a GPS place (33° 18' 30.5" N, 44° 22'
// 10" E); XMP repeating the place; a comment or text chunk holding a script;
// and a script appended after the picture's end.
const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/4QCgRXhpZgAATU0AKgAAAAgAAwEPAAIAAAAEQ2FtAAESAAMAAAABAAYAAIglAAQAAAABAAAAMgAAAAAABAABAAIAAAACTgAAAAACAAUAAAADAAAAaAADAAIAAAACRQAAAAAEAAUAAAADAAAAgAAAAAAAAAAhAAAAAQAAABIAAAABAAAAPQAAAAIAAAAsAAAAAQAAABYAAAABAAAACgAAAAH/4QDzaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wLwA8eDp4bXBtZXRhIHhtbG5zOng9ImFkb2JlOm5zOm1ldGEvIj48cmRmOlJERiB4bWxuczpyZGY9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkvMDIvMjItcmRmLXN5bnRheC1ucyMiPjxyZGY6RGVzY3JpcHRpb24geG1sbnM6ZXhpZj0iaHR0cDovL25zLmFkb2JlLmNvbS9leGlmLzEuMC8iIGV4aWY6R1BTTGF0aXR1ZGU9IjMzLDE4LjVOIi8+PC9yZGY6UkRGPjwveDp4bXBtZXRhPv/+ABs8c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+/9sAQwAQCwwODAoQDg0OEhEQExgoGhgWFhgxIyUdKDozPTw5Mzg3QEhcTkBEV0U3OFBtUVdfYmdoZz5NcXlwZHhcZWdj/9sAQwEREhIYFRgvGhovY0I4QmNjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2Nj/8AAEQgACAAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/aAAwDAQACEQMRAD8Ax6KKK4T6g//ZPHNjcmlwdD5hbGVydCgyKTwvc2NyaXB0Pg==";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAIXRFWHRDb21tZW50ADxzY3JpcHQ+YWxlcnQoMSk8L3NjcmlwdD4DACiAAAAAmGVYSWZNTQAqAAAACAADAQ8AAgAAAARDYW0AARIAAwAAAAEABgAAiCUABAAAAAEAAAAyAAAAAAAEAAEAAgAAAAJOAAAAAAIABQAAAAMAAABoAAMAAgAAAAJFAAAAAAQABQAAAAMAAACAAAAAAAAAACEAAAABAAAAEgAAAAEAAAA9AAAAAgAAACwAAAABAAAAFgAAAAEAAAAKAAAAAbHwBOsAAAAUSURBVHicYzwhJ8eADTBhFR20EgDQygEUPmOomQAAAABJRU5ErkJggjxzY3JpcHQ+YWxlcnQoMik8L3NjcmlwdD4=";
const WEBP = "UklGRqwBAABXRUJQVlA4WAoAAAAMAAAABwAABwAAVlA4TBEAAAAvB8ABAAdQjyLXo/+BiOh/AABFWElGmAAAAE1NACoAAAAIAAMBDwACAAAABENhbQABEgADAAAAAQAGAACIJQAEAAAAAQAAADIAAAAAAAQAAQACAAAAAk4AAAAAAgAFAAAAAwAAAGgAAwACAAAAAkUAAAAABAAFAAAAAwAAAIAAAAAAAAAAIQAAAAEAAAASAAAAAQAAAD0AAAACAAAALAAAAAEAAAAWAAAAAQAAAAoAAAABWE1QINQAAAA8eDp4bXBtZXRhIHhtbG5zOng9ImFkb2JlOm5zOm1ldGEvIj48cmRmOlJERiB4bWxuczpyZGY9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkvMDIvMjItcmRmLXN5bnRheC1ucyMiPjxyZGY6RGVzY3JpcHRpb24geG1sbnM6ZXhpZj0iaHR0cDovL25zLmFkb2JlLmNvbS9leGlmLzEuMC8iIGV4aWY6R1BTTGF0aXR1ZGU9IjMzLDE4LjVOIi8+PC9yZGY6UkRGPjwveDp4bXBtZXRhPjxzY3JpcHQ+YWxlcnQoMik8L3NjcmlwdD4=";

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));
const has = (b: Uint8Array, needle: number[] | string) => Buffer.from(b).includes(Buffer.from(typeof needle === "string" ? needle : Uint8Array.from(needle)));
// 30.5 seconds is stored as the fraction 61/2, in either byte order.
const SECONDS_LE = [61, 0, 0, 0, 2, 0, 0, 0];
const SECONDS_BE = [0, 0, 0, 61, 0, 0, 0, 2];

describe("uploaded pictures lose where they were taken and anything hidden", () => {
  for (const [name, b64, mime] of [
    ["JPEG", JPEG, "image/jpeg"],
    ["PNG", PNG, "image/png"],
    ["WebP", WEBP, "image/webp"],
  ] as const) {
    it(name, () => {
      const before = bytes(b64);
      expect(has(before, SECONDS_LE) || has(before, SECONDS_BE)).toBe(true);
      expect(has(before, "<script>")).toBe(true);

      const after = cleanImage(before, mime);
      expect(has(after, SECONDS_LE)).toBe(false);
      expect(has(after, SECONDS_BE)).toBe(false);
      expect(has(after, "GPSLatitude")).toBe(false);
      expect(has(after, "<script>")).toBe(false);
      // The camera name (and so the rest of the EXIF, orientation included) stays.
      expect(has(after, "Cam\0")).toBe(true);
      // Still the same kind of file, and the original was not changed.
      expect(Buffer.from(after.subarray(0, 4)).equals(Buffer.from(before.subarray(0, 4)))).toBe(true);
      expect(has(before, "<script>")).toBe(true);
    });
  }

  it("ends where the picture ends", () => {
    const jpeg = cleanImage(bytes(JPEG), "image/jpeg");
    expect([...jpeg.subarray(-2)]).toEqual([0xff, 0xd9]);
    const png = cleanImage(bytes(PNG), "image/png");
    expect(Buffer.from(png.subarray(-8, -4)).toString("latin1")).toBe("IEND");
    const webp = cleanImage(bytes(WEBP), "image/webp");
    expect(Buffer.from(webp).readUInt32LE(4) + 8).toBe(webp.length);
  });

  it("leaves a file it can't follow as it came", () => {
    const odd = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff]);
    expect(cleanImage(odd, "image/jpeg")).toBe(odd);
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0xff, 0xff, 0x49, 0x44, 0x41, 0x54]);
    expect(cleanImage(png, "image/png")).toBe(png);
    expect(cleanImage(Uint8Array.from([1, 2, 3]), "image/gif")).toEqual(Uint8Array.from([1, 2, 3]));
  });
});
