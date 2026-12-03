package cz.viacrm.crm.ext.reports;

import static org.jooq.impl.DSL.field;
import static org.jooq.impl.DSL.name;

import cz.viacrm.crm.extensions.ExtensionApi.Extension;
import cz.viacrm.crm.identity.IdentityApi;
import cz.viacrm.crm.records.RecordApi;
import cz.viacrm.crm.tenant.TenantApi;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.stream.Collectors;
import org.jooq.DSLContext;
import org.jooq.Field;
import org.jooq.Record;
import org.jooq.Table;
import org.jooq.impl.SQLDataType;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Správa konkrétního přístupu k reportům přes sdílení záznamů v ACL jádra. */
@Service
@Extension("reports")
class ReportAccessService {

    private static final String ENTITY_NAME = "ReportDefinition";
    private static final String SOURCE_KIND = "report-access";
    private static final Field<String> ENTITY = field(name("entity"), SQLDataType.VARCHAR);
    private static final Field<UUID> RECORD_ID = field(name("record_id"), SQLDataType.UUID);
    private static final Field<UUID> USER_ID = field(name("user_id"), SQLDataType.UUID);
    private static final Field<String> SOURCE_KIND_FIELD = field(name("source_kind"), SQLDataType.VARCHAR);
    private static final Field<String> SOURCE_ENTITY = field(name("source_entity"), SQLDataType.VARCHAR);
    private static final Field<UUID> SOURCE_ID = field(name("source_id"), SQLDataType.UUID);

    private final DSLContext dsl;
    private final RecordApi records;
    private final IdentityApi identity;

    ReportAccessService(DSLContext dsl, RecordApi records, IdentityApi identity) {
        this.dsl = dsl;
        this.records = records;
        this.identity = identity;
    }

    @Transactional(readOnly = true)
    boolean canEdit(UUID reportId) {
        return records.canEdit(ENTITY_NAME, reportId);
    }

    @Transactional(readOnly = true)
    List<UUID> users(UUID reportId) {
        records.get(ENTITY_NAME, reportId);
        return dsl.select(USER_ID)
                .from(table())
                .where(source(reportId))
                .orderBy(USER_ID)
                .fetch(USER_ID);
    }

    @Transactional
    List<UUID> update(UUID reportId, List<UUID> requestedUsers) {
        if (!records.canEdit(ENTITY_NAME, reportId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        records.get(ENTITY_NAME, reportId);
        Set<UUID> selected = requestedUsers == null
                ? Set.of()
                : requestedUsers.stream().filter(id -> id != null).collect(Collectors.toCollection(TreeSet::new));
        var users = identity.findUsers(selected);
        if (users.size() != selected.size() || users.values().stream().anyMatch(user -> !user.active())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Vyberte pouze aktivní uživatele CRM.");
        }

        dsl.deleteFrom(table()).where(source(reportId)).execute();
        for (UUID userId : selected) {
            records.share(ENTITY_NAME, reportId, userId, "read", SOURCE_KIND, ENTITY_NAME, reportId);
        }
        return List.copyOf(selected);
    }

    private static Table<Record> table() {
        return TenantApi.current().table("record_share");
    }

    private static org.jooq.Condition source(UUID reportId) {
        return ENTITY.eq(ENTITY_NAME)
                .and(RECORD_ID.eq(reportId))
                .and(SOURCE_KIND_FIELD.eq(SOURCE_KIND))
                .and(SOURCE_ENTITY.eq(ENTITY_NAME))
                .and(SOURCE_ID.eq(reportId));
    }
}
