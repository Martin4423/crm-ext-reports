package cz.viacrm.crm.ext.reports;

import cz.viacrm.crm.extensions.ExtensionApi.Extension;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Nastavení dostupnosti reportů pro uživatele a jeho změna administrátorem. */
@RestController
@Extension("reports")
class ReportEntitySettingsController {

    record Setting(boolean enabled) {}

    private final ReportEntitySettingsService settings;

    ReportEntitySettingsController(ReportEntitySettingsService settings) {
        this.settings = settings;
    }

    @GetMapping("/api/v1/ext/reports/entities/{entity}")
    Setting get(@PathVariable String entity) {
        return new Setting(settings.enabled(entity));
    }

    @PutMapping("/api/v1/admin/ext/reports/entities/{entity}")
    Setting set(@PathVariable String entity, @RequestBody Setting request) {
        settings.setEnabled(entity, request.enabled());
        return request;
    }
}
