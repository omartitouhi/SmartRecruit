package com.smartrecruit.application.webhook;

import org.springframework.stereotype.Component;

import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;

/**
 * Which addresses the server accepts to call: https on a public host. Without this an owner could make it reach the
 * internal network (SSRF). Checked again before each sending, as a name may point elsewhere later.
 * ponytail: the name is resolved once more by the HTTP client; send through an egress proxy if that gap matters.
 */
@Component
public class WebhookTargets {

    public boolean isAllowed(String url) {
        try {
            URI uri = URI.create(url);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
                    || uri.getPort() > 65_535) {
                return false;
            }
            for (InetAddress address : InetAddress.getAllByName(uri.getHost())) {
                if (!isPublic(address)) {
                    return false;
                }
            }
            return true;
        } catch (IllegalArgumentException | UnknownHostException e) {
            return false;
        }
    }

    static boolean isPublic(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) {
            return false;
        }
        byte[] b = address.getAddress();
        if (address instanceof Inet6Address) {
            // Only 2000::/3 is public; without 2002::/16 which, like ::a.b.c.d and 64:ff9b::/96, embeds an IPv4 address.
            return (b[0] & 0xe0) == 0x20 && !(b[0] == 0x20 && b[1] == 0x02);
        }
        int first = b[0] & 0xff;
        int second = b[1] & 0xff;
        // 0.0.0.0/8, 100.64.0.0/10 (shared by carriers) and 240.0.0.0/4
        return first != 0 && first < 240 && !(first == 100 && second >= 64 && second < 128);
    }
}
