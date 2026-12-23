package com.smartrecruit.dashboard.repository;

import com.smartrecruit.dashboard.model.FaqArticle;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface FaqArticleRepository extends JpaRepository<FaqArticle, UUID> {
}
