import { Model, DataTypes, Sequelize, Optional } from 'sequelize';

export interface LeaveBalanceAttributes {
  id: number;
  employee_id: number;
  leave_type_id: number;
  year: number;
  month: number;
  allocated_days: number;
  used_days: number;
  pending_days: number;
  remaining_days: number;
  monthly_casual_used: number;
  monthly_sick_used: number;
  emergency_leave_used: number;
  total_leave_balance: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export type LeaveBalanceCreationAttributes = Optional<
  LeaveBalanceAttributes,
  | 'id'
  | 'month'
  | 'used_days'
  | 'pending_days'
  | 'monthly_casual_used'
  | 'monthly_sick_used'
  | 'emergency_leave_used'
  | 'total_leave_balance'
>;

export class LeaveBalance
  extends Model<LeaveBalanceAttributes, LeaveBalanceCreationAttributes>
  implements LeaveBalanceAttributes
{
  public id!: number;
  public employee_id!: number;
  public leave_type_id!: number;
  public year!: number;
  public month!: number;
  public allocated_days!: number;
  public used_days!: number;
  public pending_days!: number;
  public remaining_days!: number;
  public monthly_casual_used!: number;
  public monthly_sick_used!: number;
  public emergency_leave_used!: number;
  public total_leave_balance!: number;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;

  public static initModel(sequelize: Sequelize): typeof LeaveBalance {
    LeaveBalance.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        employee_id: { type: DataTypes.BIGINT, allowNull: false },
        leave_type_id: { type: DataTypes.INTEGER, allowNull: false },
        year: { type: DataTypes.INTEGER, allowNull: false },
        month: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
        allocated_days: { type: DataTypes.DECIMAL(5, 1), allowNull: false, defaultValue: 0 },
        used_days: { type: DataTypes.DECIMAL(5, 1), allowNull: false, defaultValue: 0 },
        pending_days: { type: DataTypes.DECIMAL(5, 1), allowNull: false, defaultValue: 0 },
        remaining_days: { type: DataTypes.DECIMAL(5, 1), allowNull: false, defaultValue: 0 },
        monthly_casual_used: { type: DataTypes.DECIMAL(5, 1), allowNull: false, defaultValue: 0 },
        monthly_sick_used: { type: DataTypes.DECIMAL(5, 1), allowNull: false, defaultValue: 0 },
        emergency_leave_used: { type: DataTypes.DECIMAL(5, 1), allowNull: false, defaultValue: 0 },
        total_leave_balance: { type: DataTypes.DECIMAL(5, 1), allowNull: false, defaultValue: 0 },
      },
      {
        sequelize,
        tableName: 'leave_balances',
        timestamps: true,
        indexes: [{ unique: true, fields: ['employee_id', 'leave_type_id', 'year'] }],
      }
    );
    return LeaveBalance;
  }
}

export default LeaveBalance;
