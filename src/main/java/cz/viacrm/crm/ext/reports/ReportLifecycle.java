package cz.viacrm.crm.ext.reports;

import static org.jooq.impl.DSL.field;
import static org.jooq.impl.DSL.name;
import static org.jooq.impl.DSL.selectOne;
import static org.jooq.impl.DSL.table;

import cz.viacrm.crm.extensions.ExtensionApi.Extension;
import cz.viacrm.crm.tenant.TenantApi;
import cz.viacrm.crm.tenant.TenantApi.TenantContext;
import org.jooq.DSLContext;
import org.jooq.impl.DSL;
import org.springframework.stereotype.Component;

/** Modulové tabulky, které nepatří do seznamu CRM entit. */
@Extension("reports")
@Component
class ReportLifecycle implements TenantApi.TenantLifecycle {

    private final DSLContext dsl;

    ReportLifecycle(DSLContext dsl) {
        this.dsl = dsl;
    }

    @Override
    public void upgrade(TenantContext tenant) {
        String schema = tenant.schema();
        if (!tableExists(schema, "reports_entity_setting")) {
            dsl.execute(
                    """
                    CREATE TABLE %s (
                        target_entity varchar(100) PRIMARY KEY,
                        enabled boolean NOT NULL DEFAULT true,
                        updated_at timestamptz NOT NULL DEFAULT now(),
                        updated_by uuid REFERENCES %s.app_user(id) ON DELETE SET NULL
                    )
                    """
                            .formatted(quoted(schema, "reports_entity_setting"), quoted(schema)));
        }
        migrateLegacyEntitySettings(tenant);
    }

    private void migrateLegacyEntitySettings(TenantContext tenant) {
        if (!tableExists(tenant.schema(), "e_report_entity_setting")) return;
        String target = quoted(tenant.schema(), "reports_entity_setting");
        String legacy = quoted(tenant.schema(), "e_report_entity_setting");
        dsl.execute(
                """
                INSERT INTO %s (target_entity, enabled, updated_at, updated_by)
                SELECT target_entity, enabled, COALESCE(updated_at, now()), updated_by
                FROM %s
                WHERE deleted_at IS NULL
                ON CONFLICT (target_entity) DO NOTHING
                """
                        .formatted(target, legacy));
    }

    private boolean tableExists(String schema, String tableName) {
        return dsl.fetchExists(selectOne()
                .from(table(name("information_schema", "tables")))
                .where(field(name("table_schema"), String.class).eq(schema))
                .and(field(name("table_name"), String.class).eq(tableName)));
    }

    private static String quoted(String schema, String table) {
        return DSL.quotedName(schema, table).toString();
    }

    private static String quoted(String schema) {
        return DSL.quotedName(schema).toString();
    }
}
