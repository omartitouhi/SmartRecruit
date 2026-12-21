package com.smartrecruit.user.service;

import com.smartrecruit.user.dto.CandidateProfileResponse;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.CandidatePhoto;
import com.smartrecruit.user.model.CandidateProfile;
import com.smartrecruit.user.repository.CandidatePhotoRepository;
import com.smartrecruit.user.repository.CandidateProfileRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.UUID;

/** Photo of a candidate (BE-USER-09): JPG or PNG of 2 MB at most, stored resized. */
@Service
@RequiredArgsConstructor
public class CandidatePhotoService {

    private final CandidateProfileRepository profiles;
    private final CandidatePhotoRepository photos;

    /** Adds or replaces the photo; 404 until the profile is created. */
    @Transactional
    public CandidateProfileResponse save(UUID candidateId, MultipartFile file) {
        CandidateProfile profile = profile(candidateId);
        byte[] content = ProfilePhotoResizer.resize(read(file));
        photos.save(new CandidatePhoto(candidateId, content));
        profile.setPhotoVersion(UUID.randomUUID());
        return CandidateProfileResponse.from(profiles.saveAndFlush(profile));
    }

    /** Idempotent. */
    @Transactional
    public void delete(UUID candidateId) {
        profile(candidateId).setPhotoVersion(null);
        photos.deleteById(candidateId);
    }

    @Transactional(readOnly = true)
    public byte[] get(UUID candidateId) {
        return photos.findById(candidateId).map(CandidatePhoto::getContent)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Aucune photo pour ce candidat"));
    }

    private CandidateProfile profile(UUID candidateId) {
        return profiles.findById(candidateId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,
                "Créez votre profil avant d'ajouter une photo"));
    }

    private static byte[] read(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Aucun fichier reçu : envoyez l'image dans le champ 'file'");
        }
        if (file.getSize() > CandidatePhoto.MAX_SIZE) {
            throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "La photo dépasse la taille maximale de 2 Mo");
        }
        try {
            return file.getBytes();
        } catch (IOException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Le fichier envoyé est illisible");
        }
    }
}
