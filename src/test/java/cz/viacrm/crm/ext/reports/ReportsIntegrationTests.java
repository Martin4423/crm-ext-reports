package cz.viacrm.crm.ext.reports;

import static org.assertj.core.api.Assertions.assertThat;

import cz.viacrm.crm.testing.Api;
import cz.viacrm.crm.testing.IntegrationTest;
import cz.viacrm.crm.testing.TestTenants;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import tools.jackson.databind.JsonNode;

@IntegrationTest
class ReportsIntegrationTests {

    @Autowired
    TestTenants tenants;

    @Test
    void entitySettingsDefaultEnabledAndCanOnlyBeChangedByAdmin() {
        Api admin = admin("reports-settings");
        String settingUrl = "/api/v1/ext/reports/entities/Account";
        String adminUrl = "/api/v1/admin/ext/reports/entities/Account";

        assertThat(admin.getJson(settingUrl).get("enabled").asBoolean()).isTrue();
        assertThat(admin.ok(admin.put(adminUrl, Map.of("enabled", false)))
                        .get("enabled")
                        .asBoolean())
                .isFalse();

        JsonNode user = admin.expect(
                admin.post(
                        "/api/v1/admin/users",
                        Map.of(
                                "userName",
                                "reports-viewer",
                                "email",
                                "viewer@test.example",
                                "name",
                                Map.of("last", "Viewer"))),
                HttpStatus.CREATED);
        Api viewer = admin.login("reports-viewer");
        assertThat(viewer.getJson(settingUrl).get("enabled").asBoolean()).isFalse();
        viewer.expect(viewer.put(adminUrl, Map.of("enabled", true)), HttpStatus.FORBIDDEN);
        admin.expect(admin.get("/api/v1/ext/reports/entities/UnknownEntity"), HttpStatus.NOT_FOUND);
        assertThat(user.get("id").asString()).isNotBlank();
    }

    @Test
    void assignedUsersCanReadButCannotEditReportDefinitions() {
        Api admin = admin("reports-access");
        JsonNode user = admin.expect(
                admin.post(
                        "/api/v1/admin/users",
                        Map.of(
                                "userName",
                                "report-reader",
                                "email",
                                "reader@test.example",
                                "name",
                                Map.of("last", "Reader"))),
                HttpStatus.CREATED);
        String userId = user.get("id").asString();
        String roleId = admin.expect(
                        admin.post(
                                "/api/v1/admin/roles",
                                Map.of(
                                        "name",
                                        "Report reader without entity access",
                                        "entities",
                                        Map.of(
                                                "ReportDefinition",
                                                Map.of(
                                                        "create", false,
                                                        "read", "none",
                                                        "edit", "none",
                                                        "delete", "none")))),
                        HttpStatus.CREATED)
                .get("id")
                .asString();
        admin.ok(admin.put("/api/v1/admin/users/" + userId + "/roles", Map.of("roleIds", List.of(roleId))));
        Api reader = admin.login("report-reader");

        JsonNode report = admin.expect(
                admin.post(
                        "/api/v1/records/ReportDefinition",
                        Map.of("name", "ACL test report", "targetEntity", "Account", "reportType", "list")),
                HttpStatus.CREATED);
        String reportId = report.get("id").asString();
        long reportVersion = report.get("version").asLong();
        JsonNode privateReport = admin.expect(
                admin.post(
                        "/api/v1/records/ReportDefinition",
                        Map.of("name", "Unshared report", "targetEntity", "Account", "reportType", "list")),
                HttpStatus.CREATED);
        String accessUrl = "/api/v1/ext/reports/" + reportId + "/access";
        String permissionsUrl = "/api/v1/ext/reports/" + reportId + "/permissions";

        assertThat(admin.getJson(permissionsUrl).get("canEdit").asBoolean()).isTrue();
        reader.expect(reader.get("/api/v1/records/ReportDefinition"), HttpStatus.FORBIDDEN);
        reader.expect(reader.get("/api/v1/records/ReportDefinition/" + reportId), HttpStatus.FORBIDDEN);
        admin.expect(admin.put(accessUrl, Map.of("userIds", List.of(userId))), HttpStatus.OK);

        assertThat(reader.getJson("/api/v1/records/ReportDefinition/" + reportId)
                        .get("id")
                        .asString())
                .isEqualTo(reportId);
        JsonNode visibleReports = reader.getJson("/api/v1/records/ReportDefinition");
        assertThat(visibleReports.at("/items").size()).isEqualTo(1);
        assertThat(visibleReports.at("/items/0/id").asString()).isEqualTo(reportId);
        reader.expect(
                reader.get("/api/v1/records/ReportDefinition/"
                        + privateReport.get("id").asString()),
                HttpStatus.NOT_FOUND);
        assertThat(reader.getJson(permissionsUrl).get("canEdit").asBoolean()).isFalse();
        assertThat(reader.getJson(accessUrl).get("userIds").size()).isEqualTo(1);
        reader.expect(reader.put(accessUrl, Map.of("userIds", List.of())), HttpStatus.FORBIDDEN);
        reader.expect(
                reader.patch("/api/v1/records/ReportDefinition/" + reportId, Map.of("name", "Changed"), reportVersion),
                HttpStatus.FORBIDDEN);
    }

    private Api admin(String prefix) {
        return tenants.api(tenants.create(prefix, "reports")).login(TestTenants.ADMIN, TestTenants.PASSWORD);
    }
}
