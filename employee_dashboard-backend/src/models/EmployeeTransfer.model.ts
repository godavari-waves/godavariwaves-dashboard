import { Model, DataTypes, Sequelize, Optional } from 'sequelize';

export interface EmployeeTransferAttributes {
  id: number;
  employee_id: number;
  from_branch_id?: number | null;
  to_branch_id: number;
  from_admin_user_id?: number | null;
  to_admin_user_id?: number | null;
  from_reporting_manager_id?: number | null;
  to_reporting_manager_id?: number | null;
  from_department_id?: number | null;
  to_department_id?: number | null;
  reason?: string | null;
  effective_date: string;
  transferred_by: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export type EmployeeTransferCreationAttributes = Optional<
  EmployeeTransferAttributes,
  | 'id'
  | 'from_branch_id'
  | 'from_admin_user_id'
  | 'to_admin_user_id'
  | 'from_reporting_manager_id'
  | 'to_reporting_manager_id'
  | 'from_department_id'
  | 'to_department_id'
  | 'reason'
>;

export class EmployeeTransfer
  extends Model<EmployeeTransferAttributes, EmployeeTransferCreationAttributes>
  implements EmployeeTransferAttributes
{
  public id!: number;
  public employee_id!: number;
  public from_branch_id?: number | null;
  public to_branch_id!: number;
  public from_admin_user_id?: number | null;
  public to_admin_user_id?: number | null;
  public from_reporting_manager_id?: number | null;
  public to_reporting_manager_id?: number | null;
  public from_department_id?: number | null;
  public to_department_id?: number | null;
  public reason?: string | null;
  public effective_date!: string;
  public transferred_by!: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;

  public static initModel(sequelize: Sequelize): typeof EmployeeTransfer {
    EmployeeTransfer.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        employee_id: { type: DataTypes.BIGINT, allowNull: false },
        from_branch_id: { type: DataTypes.INTEGER, allowNull: true },
        to_branch_id: { type: DataTypes.INTEGER, allowNull: false },
        from_admin_user_id: { type: DataTypes.INTEGER, allowNull: true },
        to_admin_user_id: { type: DataTypes.INTEGER, allowNull: true },
        from_reporting_manager_id: { type: DataTypes.BIGINT, allowNull: true },
        to_reporting_manager_id: { type: DataTypes.BIGINT, allowNull: true },
        from_department_id: { type: DataTypes.INTEGER, allowNull: true },
        to_department_id: { type: DataTypes.INTEGER, allowNull: true },
        reason: { type: DataTypes.STRING(500), allowNull: true },
        effective_date: { type: DataTypes.DATEONLY, allowNull: false },
        transferred_by: { type: DataTypes.INTEGER, allowNull: false },
      },
      { sequelize, tableName: 'employee_transfers', timestamps: true }
    );
    return EmployeeTransfer;
  }
}

export default EmployeeTransfer;
