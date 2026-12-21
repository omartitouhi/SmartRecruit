package com.smartrecruit.user.service;

import com.smartrecruit.user.exception.ApiException;
import org.springframework.http.HttpStatus;

import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;

/**
 * Turns the PNG or JPEG sent by a candidate into a small JPEG (BE-USER-09). The format is found from the
 * content. Encoding the pixels again also drops the metadata of the file, such as where it was taken.
 */
final class ProfilePhotoResizer {

    /** Longest side of the stored photo, in pixels. */
    static final int MAX_SIDE = 512;

    /** A tiny file can announce a gigantic image: refused before its pixels are decoded. */
    static final long MAX_PIXELS = 50_000_000;

    private static final Set<String> FORMATS = Set.of("png", "jpeg");

    private ProfilePhotoResizer() {
    }

    static byte[] resize(byte[] file) {
        try (ImageInputStream input = ImageIO.createImageInputStream(new ByteArrayInputStream(file))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(input);
            ImageReader reader = readers.hasNext() ? readers.next() : null;
            if (reader == null || !FORMATS.contains(reader.getFormatName().toLowerCase(Locale.ROOT))) {
                throw refused("La photo doit être un fichier JPG ou PNG");
            }
            try {
                reader.setInput(input, true, true);
                return toJpeg(read(reader));
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException e) {
            // ImageIO also throws unchecked exceptions on a damaged file.
            throw e instanceof ApiException refused ? refused : refused("Cette image est illisible");
        }
    }

    /** Skips pixels of a big image while decoding, so the memory used stays small. */
    private static BufferedImage read(ImageReader reader) throws IOException {
        int width = reader.getWidth(0);
        int height = reader.getHeight(0);
        if ((long) width * height > MAX_PIXELS) {
            throw refused("Cette image a trop de pixels : réduisez-la");
        }
        ImageReadParam param = reader.getDefaultReadParam();
        int step = Math.max(1, Math.max(width, height) / (2 * MAX_SIDE));
        param.setSourceSubsampling(step, step, 0, 0);
        return reader.read(0, param);
    }

    private static byte[] toJpeg(BufferedImage image) throws IOException {
        double scale = Math.min(1, (double) MAX_SIDE / Math.max(image.getWidth(), image.getHeight()));
        int width = Math.max(1, (int) Math.round(image.getWidth() * scale));
        int height = Math.max(1, (int) Math.round(image.getHeight() * scale));
        BufferedImage resized = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = resized.createGraphics();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            // JPEG has no transparency: white behind a transparent PNG.
            graphics.drawImage(image, 0, 0, width, height, Color.WHITE, null);
        } finally {
            graphics.dispose();
        }
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        if (!ImageIO.write(resized, "jpg", output)) {
            throw new IOException("No JPEG writer");
        }
        return output.toByteArray();
    }

    private static ApiException refused(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }
}
