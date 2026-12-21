package com.smartrecruit.user.dto;

import com.smartrecruit.user.model.CompanySite;

import java.util.UUID;

/** Site of a company (BE-COMP-13). */
public record CompanySiteResponse(UUID id, String name, String address, String city) {

    public static CompanySiteResponse from(CompanySite site) {
        return new CompanySiteResponse(site.getId(), site.getName(), site.getAddress(), site.getCity());
    }
}
