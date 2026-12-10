/*
 * ts-grm is a pure TypeScript database ORM built on type-level programming.
 * 
 * Design principles:
 * - Zero code generation, pure TypeScript type inference
 * - No entity object instantiation — maps database rows directly to DTOs
 * - No runtime reflection — performance on par with handwritten SQL
 * - Full type safety, full SQL features
 * - Like GraphQL, clients can query exact shape of data they need
 * - Like the inversed GraphQL, clients can save exact shape of data they need
 * 
 * @author 陈涛 (Chen Tao)
 */

import { ScalarType, spi } from "@ts-grm/core";
import { AbstractNodeRender } from "./abstract_node_render";
import { NodeRender, NodeRenderContext } from "./node_render";
import { Precedence } from "@/sql/precedence";
import { AbstractDriver } from "./abstract_drivier";
import { TransactionManager } from "@/transaction/transaction_manger";
import { OraclePool, OracleTransactionManager } from "@/transaction/oracle_transaction_manager";
import { MetadataError } from "@/error/metadata_error";
import { Composite, Statement, RootProjectionCaluse, RootQueryWrapper, Value } from "@/sql/fragment";
import { projectionScope } from "./utils";
import { PaginationStrategy, PaginationTransformer, UpdateStrategy } from "./deriver";
import { UnsupportedFeatureError } from "@/error/unsupported_feature_error";

export class OracleDriver extends AbstractDriver {

    constructor(
        protected readonly pool: OraclePool
    ) {
        super();
    }

    override get name(): string {
        return "Oracle";
    }

    override get nameParameterPrefix(): string | undefined {
        return ":";
    }

    override get paginationStrategy(): PaginationStrategy {
        return paginationTransformer;
    }

    override get isRecursiveKeywordRequired(): boolean {
        return false;
    }

    override typeName(scalarType: ScalarType<any>): string {
        switch (scalarType.kind) {
            case "STR":
                const len = scalarType.length!;
                if (len > 4000) {
                    return "clob";
                }
                return `varchar2(${len})`;
            case "TEXT":
                return "clob";
            case "BOOL":
                return "number(1)";
            case "I8":
                return "number(3)";
            case "I16":
                return "number(5)";
            case "I32":
                return "number(10)";
            case "I64":
                return "number(19)";
            case "F32":
                return "binary_float";
            case "F64":
                return "binary_double";
            case "NUM":
                return `number(${scalarType.precision}, ${scalarType.scale})`;
            case "DATETIME":
                return "timestamp";
            case "BINARY":
                return "blob";
            case "JSON":
                return "clob";
            case "JSONB":
                return "json";
            default:
                throw new MetadataError(`Unsupported scalar type: ${scalarType.kind}`);
        }
    }

    override writeTableDeletion(tableName: string, writer: spi.CodeWriter): void {
        writer.code("begin");
        writer.scope({
            kind: "BLANK",
            multiline: true
        }, () => {
            writer.code(`execute immediate 'drop table ${tableName}'`).newLine(";");
        });
        writer.code("exception");
        writer.scope({
            kind: "BLANK",
            multiline: true
        }, () => {
            writer.code("when others then");
            writer.scope({
                kind: "BLANK",
                multiline: true
            }, () => {
                writer.code("if sqlcode != -942 then");
                writer.scope({
                    kind: "BLANK",
                    multiline: true
                }, () => {
                    writer.code("raise").newLine(";");
                }); 
                writer.code("end if").newLine(";")
            });
        });
        writer.code("end").newLine(";");
    }

    protected override createTransactionManager(): TransactionManager {
        return new OracleTransactionManager(this.pool);
    }

    protected override createNodeRender(): NodeRender {
        return new OracleNodeRender(this);
    }

    override get updateStrategy(): UpdateStrategy {
        return {
            multipleTableMode: "NONE",
            rootTableUnderFrom: false,
            unqualifiedPrimaryTable: false,
            returnable: true
        };
    }
}

export class OracleNodeRender extends AbstractNodeRender {

    override renderDtPlusExpr(expr: spi.DtPlusExpr, ctx: NodeRenderContext): void {
        
        let value = expr.neg ? -expr.value : expr.value;
        const unit = expr.unit;
        
        if (unit === "MONTHS" || unit === "YEARS" || unit === "QUARTERS" 
            ||  unit === "DECADES" || unit === "CENTURIES"
        ) {
            let months = value;
            if (unit === "QUARTERS") {
                months = value * 3
            } else if (unit === "YEARS") {
                months = value * 12;
            } else if (unit === "DECADES") {
                months = value * 120;
            } else if (unit === "CENTURIES") {
                months = value * 1200;
            }

            using _ = ctx.withPrecedence(Precedence.PLUS);
            ctx.render(expr.expr);
            ctx.text(" ");
            ctx.text(months < 0 ? "-" : "+");
            ctx.text(" NUMTOYMINTERVAL(");
            ctx.text(Math.abs(months).toString());
            ctx.text(", 'MONTH')");
        } else {
            let seconds = value;
            if (unit === "DAYS") {
                seconds = value * 86400;
            } else if (unit === "HOURS") {
                seconds = value * 3600;
            } else if (unit === "MINUTES") {
                seconds = value * 60;
            } else if (unit === "WEEKS") {
                seconds = value * 604800;
            } else if (unit === "MILLISECONDS") {
                seconds = value / 1000
            } else if (unit === "MICROSECONDS") { 
                seconds = value / 1000000;
            } else if (unit === "NANOSECONDS") {
                seconds = value / 1000000000;
            }

            using _ = ctx.withPrecedence(Precedence.PLUS);
            ctx.render(expr.expr);
            ctx.text(" ");
            ctx.text(seconds < 0 ? "-" : "+");
            ctx.text(" NUMTODSINTERVAL(");
            ctx.text(Math.abs(seconds).toString());
            ctx.text(", 'SECOND')");
        }
    }

    override renderDtDiffExpr(
        expr: spi.DtDiffExpr, 
        ctx: NodeRenderContext
    ): void {
        if (expr.unit === "DAYS") {
            this._renderDtDiffExpr(expr, ctx);
            return;
        }
        using _ = ctx.withPrecedence(Precedence.TIMES);
        this._renderDtDiffExpr(expr, ctx);
        switch (expr.unit) {
            case "NANOSECONDS":
                ctx.text(" * 86400000000000");
                break;
            case "MICROSECONDS":
                ctx.text(" * 86400000000");
                break;
            case "MILLISECONDS":
                ctx.text(" * 86400000");
                break;
            case "SECONDS":
                ctx.text(" * 86400");
                break;
            case "MINUTES":
                ctx.text(" * 1440");
                break;
            case "HOURS":
                ctx.text(" * 24");
                break;
            case "WEEKS":
                ctx.text(" / 7");
                break;
            case "MONTHS":
                ctx.text(" / 30.436875");
                break;
            case "QUARTERS":
                ctx.text(" / 91.310625");
                break;
            case "YEARS":
                ctx.text(" / 365.2425");
                break;
            case "DECADES":
                ctx.text(" / 3652.425");
                break;
            case "CENTURIES":
                ctx.text(" / 36524.25");
                break;
        }
    }

    private _renderDtDiffExpr(
        expr: spi.DtDiffExpr, 
        ctx: NodeRenderContext
    ) {
        using _ = ctx.withPrecedence(Precedence.PLUS);
        this._renderToDate(expr.expr, ctx);
        ctx.text(" - ");
        this._renderToDate(expr.valueExpr, ctx);
    }

    private _renderToDate(
        expr: spi.AbstractDtExpr,
        ctx: NodeRenderContext
    ) {
        ctx.render("cast (")
        using _ = ctx.withPrecedence(Precedence.ROOT);
        ctx.render(expr);
        ctx.render(" as date)");
    }
}

const paginationTransformer: PaginationTransformer = (original, options) => {
    const query = original.fragments!.find(f => f instanceof Statement) as Statement | undefined;
    if (query == null) {
        throw new UnsupportedFeatureError(
            `Unable to paginate a set operation query (UNION, UNION ALL, EXCEPT, EXCEPT ALL, ` +
            `INTERSECT, or INTERSECT ALL) using "OracleDriver": pagination for SQL Server 2005~2008 ` +
            `relies on wrapping the query with "ROW_NUMBER() OVER(...)", which cannot be applied directly ` +
            `on top of a set operation query. To fix this, either use "Oracle12Driver" (or a later ` +
            `version), which supports "OFFSET ... FETCH NEXT ... ROWS ONLY" and can paginate set operation ` +
            `queries directly, or restructure the query so pagination is applied to each sub-query ` +
            `individually before the set operation is performed.`
        );
    }
    const projection = query.fragments!.find(f => f instanceof RootProjectionCaluse) as RootProjectionCaluse;
    if (options.offset == null) {
        return new Composite()
            .add("select ")
            .add(projectionScope(projection, "core__"))
            .add("\nfrom ")
            .add(
                new RootQueryWrapper().add(original)
            )
            .add(" core__ \nwhere rownum <= ")
            .add(new Value(options.limit))
    }    
    return new Composite()
        .add("select")
        .add(projectionScope(projection))
        .add("\nfrom ")
        .add(
            new RootQueryWrapper()
                .add(
                    new Composite()
                        .add("select ")
                        .add(
                            projectionScope(projection, "core__")
                                .separator()
                                .add("rownum rn__")
                        )
                        .add("\nfrom ")
                        .add(
                            new RootQueryWrapper().add(original)
                        )
                        .add(" core__\nwhere rownum <= ")
                        .add(new Value(options.limit + options.offset))
                )
        )
        .add("\nwhere rn__ > ")
        .add(new Value(options.offset));
};