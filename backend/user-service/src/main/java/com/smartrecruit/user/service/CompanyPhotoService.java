package com.smartrecruit.user.service;

import com.smartrecruit.user.dto.CompanyPhotoResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.model.CompanyPhoto;
import com.smartrecruit.user.repository.CompanyPhotoRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Photos of the company page (BE-COMP-15): 10 at most, PNG, JPEG or WebP of 2 MB at most recognised by their
 * first bytes (SVG is refused since it may carry scripts), in the order chosen by the recruiters.
 */
@Service
@RequiredArgsConstructor
public class CompanyPhotoService {

    static final int MAX_PHOTOS = 10;

    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n'};
    private static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF};
    private static final byte[] RIFF = "RIFF".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] WEBP = "WEBP".getBytes(StandardCharsets.US_ASCII);

    private final CompanyService companyService;
    private final CompanyPhotoRepository photos;

    /** Adds the photo at the end. */
    @Transactional
    public List<CompanyPhotoResponse> add(UUID accountId, UUID companyId, MultipartFile file) {
        byte[] content = read(file);
        String contentType = contentTypeOf(content).orElseThrow(() -> new ApiException(HttpStatus.BAD_REQUEST,
                "La photo doit être un fichier PNG, JPEG ou WebP"));
        Company company = companyService.lockForMember(accountId, companyId);
        if (company.getPhotoIds().size() >= MAX_PHOTOS) {
            throw new ApiException(HttpStatus.CONFLICT, "10 photos au plus : supprimez-en une pour en ajouter une autre");
        }
        UUID id = UUID.randomUUID();
        photos.save(new CompanyPhoto(id, companyId, contentType, content));
        company.getPhotoIds().add(id);
        return CompanyPhotoResponse.of(company);
    }

    /** The new order must hold every photo of the company, once. */
    @Transactional
    public List<CompanyPhotoResponse> reorder(UUID accountId, UUID companyId, List<UUID> order) {
        Company company = companyService.lockForMember(accountId, companyId);
        if (order.size() != company.getPhotoIds().size()
                || !new HashSet<>(order).equals(new HashSet<>(company.getPhotoIds()))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "L'ordre doit contenir chaque photo de l'entreprise une seule fois");
        }
        for (int i = 0; i < order.size(); i++) {
            company.getPhotoIds().set(i, order.get(i));
        }
        return CompanyPhotoResponse.of(company);
    }

    @Transactional
    public void delete(UUID accountId, UUID companyId, UUID photoId) {
        Company company = companyService.lockForMember(accountId, companyId);
        if (!company.getPhotoIds().remove(photoId)) {
            throw notFound();
        }
        photos.deleteById(photoId);
    }

    @Transactional(readOnly = true)
    public CompanyPhoto get(UUID companyId, UUID photoId) {
        return photos.findByIdAndCompanyId(photoId, companyId).orElseThrow(CompanyPhotoService::notFound);
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "Photo introuvable");
    }

    private static byte[] read(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Aucun fichier reçu : envoyez l'image dans le champ 'file'");
        }
        if (file.getSize() > CompanyPhoto.MAX_SIZE) {
            throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "La photo dépasse la taille maximale de 2 Mo");
        }
        try {
            return file.getBytes();
        } catch (IOException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Le fichier envoyé est illisible");
        }
    }

    private static Optional<String> contentTypeOf(byte[] content) {
        if (hasAt(content, 0, PNG)) {
            return Optional.of(MediaType.IMAGE_PNG_VALUE);
        }
        if (hasAt(content, 0, JPEG)) {
            return Optional.of(MediaType.IMAGE_JPEG_VALUE);
        }
        // RIFF <size on 4 bytes> WEBP
        return hasAt(content, 0, RIFF) && hasAt(content, 8, WEBP) ? Optional.of("image/webp") : Optional.empty();
    }

    private static boolean hasAt(byte[] content, int offset, byte[] signature) {
        return content.length >= offset + signature.length
                && Arrays.equals(content, offset, offset + signature.length, signature, 0, signature.length);
    }
}
