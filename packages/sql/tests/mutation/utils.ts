import { SqlClientImplementor } from "@/sql_client";
import { DeletionResult, SqlClient } from "@ts-grm/core";

export function setRollbackOnly(
    sqlClient: SqlClient,
): void {
    (sqlClient as SqlClientImplementor).driver.transactionManager.setRollbackOnly();
}

export function deletionResultJSON(
    result: DeletionResult 
): any {
    return (result as any).toJSON();
}
