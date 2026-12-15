import { describe, it, expect } from "vitest";
import { newSqlRecord, UNKNOWN_ARG } from "../utils";
import { useSqliteClientWithData } from "../data_utils";
import { AUTHOR, BOOK, BOOK_STORE, COMMENT } from "../model/model";
import { dsl, err } from "@ts-grm/core";
import { setRollbackOnly } from "./utils";

describe("DeleteSqliteTest", () => {

    const sqlRecord = newSqlRecord();

    const sqlClient = useSqliteClientWithData(sqlRecord);

    it("deleteBySelf", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return sqlClient
                .createDelete(dsl.associationModel(BOOK, "authors"), association => {
                    return association.targetId.eq(2)
                })
                .returning("sourceId", "targetId")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                delete 
                from 
                    book_author_mapping 
                where 
                    book_author_mapping.author_id = ?
                returning 
                    book_id,
                    author_id
            `,
            args: [2],
            purpose: "delete(AUTO)"
        });
        expect(result).toEqual({ 
            affectedRowCount: 3, 
            rows: [ [ 1, 2 ], [ 2, 2 ], [ 3, 2 ] ] 
        });
    });

    it("deleteByParentFailed1", () => {
        expect(() => {
            sqlClient.createDelete(BOOK, BOOK_STORE, (_1, _2) => undefined)
        }).toThrow(
            new err.ArgumentError(
                "\"createDelete\" does not accept multiple models. The current database (sqlite) does not support multi-table DELETE statements."
            )
        );
    });

    it("deleteByParentFailed2", () => {
        expect(() => {
            sqlClient.createDelete(BOOK, book => book.store().name.eq("MANNING"))
        }).toThrow(
            new err.StateError(
                "Cannot create joined tables from the current table: the DELETE statement of the current database (sqlite) does not support multi-table operations."
            )
        );
    });

    it("deleteLogically", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createDelete(COMMENT, c => c.name.ilike("%y%"))
                .returning("id", "name")
                .execute();
        });
        sqlRecord.assert({
            sql: `
                update "COMMENT" 
                set
                    DELETED_AT = ?
                where 
                    lower("COMMENT".NAME) like ?
                returning 
                    ID,
                    NAME
            `,
            args: [UNKNOWN_ARG, "%y%"],
            purpose: "delete(AUTO)"
        });
        expect(result).toEqual({ 
            affectedRowCount: 1, 
            rows: [ [ 1, 'Delayed' ] ] 
        });
    });

    it("deleteLogicallyFailed", async () => {
        await expect(async () => {
            await sqlClient.createDelete(BOOK, _ => undefined).execute({
                mode: "LOGICAL"
            });
        }).rejects.toThrow(
            new err.ArgumentError("The entity \"Book\" does not support logical delete")
        );
    });

    it("dissociate", async () => {
        const result = await sqlClient.execute(async () => {
            setRollbackOnly(sqlClient);
            return await sqlClient
                .createDelete(AUTHOR, c => c.name().firstName.eq("Alex"))
                .returning("id", "name.firstName", "name.lastName", "gender")
                .execute({
                    dissociateAction: "DELETE"
                });
        });
        sqlRecord.log();
        console.log(result);
    });
});