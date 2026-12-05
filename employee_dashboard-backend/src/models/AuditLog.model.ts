import { Model, DataTypes, Sequelize, Optional } from 'sequelize';

export interface AuditLogAttributes {
  id: number;
  activity_id?: string | null;
  user_id?: number | null;
  admin_name?: string | null;
  branch_id?: number | null;
  branch_name?: string | null;
  office_location?: string | null;
  module?: string | null;
  affected_record?: string | null;
  action: string;
  entity_type: string;
  entity_id?: number | null;
  old_values?: string | null;
  new_values?: string | null;
  status?: string | null;
  reason?: string | null;
  ip_address?: string | null;
  user_agent?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type AuditLogCreationAttributes = Optional<
  AuditLogAttributes,
  | 'id'
  | 'activity_id'
  | 'user_id'
  | 'admin_name'
  | 'branch_id'
  | 'branch_name'
  | 'office_location'
  | 'module'
  | 'affected_record'
  | 'entity_id'
  | 'old_values'
  | 'new_values'
  | 'status'
  | 'reason'
  | 'ip_address'
  | 'user_agent'
>;

export class AuditLog
  extends Model<AuditLogAttributes, AuditLogCreationAttributes>
  implements AuditLogAttributes
{
  public id!: number;
  public activity_id?: string | null;
  public user_id?: number | null;
  public admin_name?: string | null;
  public branch_id?: number | null;
  public branch_name?: string | null;
  public office_location?: string | null;
  public module?: string | null;
  public affected_record?: string | null;
  public action!: string;
  public entity_type!: string;
  public entity_id?: number | null;
  public old_values?: string | null;
  public new_values?: string | null;
  public status?: string | null;
  public reason?: string | null;
  public ip_address?: string | null;
  public user_agent?: string | null;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;

  public static initModel(sequelize: Sequelize): typeof AuditLog {
    AuditLog.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        activity_id: { type: DataTypes.STRING(48), allowNull: true },
        user_id: { type: DataTypes.INTEGER, allowNull: true },
        admin_name: { type: DataTypes.STRING(150), allowNull: true },
        branch_id: { type: DataTypes.INTEGER, allowNull: true },
        branch_name: { type: DataTypes.STRING(150), allowNull: true },
        office_location: { type: DataTypes.STRING(200), allowNull: true },
        module: { type: DataTypes.STRING(80), allowNull: true },
        affected_record: { type: DataTypes.STRING(200), allowNull: true },
        action: { type: DataTypes.STRING(80), allowNull: false },
        entity_type: { type: DataTypes.STRING(80), allowNull: false },
        entity_id: { type: DataTypes.INTEGER, allowNull: true },
        old_values: { type: DataTypes.TEXT, allowNull: true },
        new_values: { type: DataTypes.TEXT, allowNull: true },
        status: { type: DataTypes.STRING(40), allowNull: true, defaultValue: 'Success' },
        reason: { type: DataTypes.STRING(300), allowNull: true },
        ip_address: { type: DataTypes.STRING(64), allowNull: true },
        user_agent: { type: DataTypes.STRING(255), allowNull: true },
      },
      { sequelize, tableName: 'audit_logs', timestamps: true }
    );
    return AuditLog;
  }
}

export default AuditLog;
