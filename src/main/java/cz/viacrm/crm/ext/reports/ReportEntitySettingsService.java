package cz.viacrm.crm.ext.reports;

import static org.jooq.impl.DSL.field;
import static org.jooq.impl.DSL.name;

import cz.viacrm.crm.extensions.ExtensionApi.Extension;
import cz.viacrm.crm.identity.IdentityApi;
import cz.viacrm.crm.metadata.MetadataApi;
import cz.viacrm.crm.tenant.TenantApi;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.jooq.DSLContext;
import org.jooq.Field;
import org.jooq.Record;
import org.jooq.Table;
import org.jooq.impl.SQLDataType;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Entitní přepínač kompaktních reportů spravovaný administrátorem CRM. */
@Service
@Extension("reports")
class ReportEntitySettingsService {

    private static final Field<OffsetDateTime> UPDATED_AT =
            field(name("updated_at"), SQLDataType.TIMESTAMPWITHTIMEZONE);
    private static final Field<UUID> UPDATED_BY = field(name("updated_by"), SQLDataType.UUID);
    private static final Field<String> TARGET_ENTITY = field(name("target_entity"), SQLDataType.VARCHAR);
    private static final Field<Boolean> ENABLED = field(name("enabled"), SQLDataType.BOOLEAN);

    private final DSLContext dsl;
    private final MetadataApi metadata;

    ReportEntitySettingsService(DSLContext dsl, MetadataApi metadata) {
        this.dsl = dsl;
        this.metadata = metadata;
    }

    @Transactional(readOnly = true)
    boolean enabled(String entity) {
        IdentityApi.require();
        requireEntity(entity);
        return dsl.select(ENABLED)
                .from(table())
                .where(TARGET_ENTITY.eq(entity))
                .fetchOptional(ENABLED)
                .orElse(true);
    }

    @Transactional
    void setEnabled(String entity, boolean enabled) {
        IdentityApi.CurrentUser user = IdentityApi.require();
        if (!user.admin()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        requireEntity(entity);
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        dsl.insertInto(table())
                .columns(TARGET_ENTITY, ENABLED, UPDATED_AT, UPDATED_BY)
                .values(entity, enabled, now, user.id())
                .onConflict(TARGET_ENTITY)
                .doUpdate()
                .set(ENABLED, enabled)
                .set(UPDATED_AT, now)
                .set(UPDATED_BY, user.id())
                .execute();
    }

    private void requireEntity(String entity) {
        if (entity == null || !metadata.current().entities().containsKey(entity)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    private static Table<Record> table() {
        return TenantApi.current().table("reports_entity_setting");
    }
}
