package cz.viacrm.crm.ext.reports;

import cz.viacrm.crm.extensions.ExtensionApi.Extension;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Přiřazení uživatelů s přístupem k reportu. */
@RestController
@Extension("reports")
@RequestMapping("/api/v1/ext/reports")
class ReportAccessController {

    record Access(List<UUID> userIds) {}

    record Permissions(boolean canEdit) {}

    private final ReportAccessService access;

    ReportAccessController(ReportAccessService access) {
        this.access = access;
    }

    @GetMapping("/{id}/access")
    Access users(@PathVariable UUID id) {
        return new Access(access.users(id));
    }

    @GetMapping("/{id}/permissions")
    Permissions permissions(@PathVariable UUID id) {
        return new Permissions(access.canEdit(id));
    }

    @PutMapping("/{id}/access")
    Access update(@PathVariable UUID id, @RequestBody Access request) {
        return new Access(access.update(id, request.userIds()));
    }
}
