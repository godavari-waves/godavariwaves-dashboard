import { Model, DataTypes, Sequelize, Optional } from 'sequelize';

export interface BranchTimingAttributes {
  id: number;
  branch_id: number;
  office_start_time: string;
  office_end_time: string;
  morning_clock_in_start: string;
  morning_clock_in_end: string;
  morning_clock_out_start: string;
  morning_clock_out_end: string;
  afternoon_clock_in_start: string;
  afternoon_clock_in_end: string;
  afternoon_clock_out_start: string;
  afternoon_clock_out_end: string;
  grace_period_minutes: number;
  late_mark_time: string;
  half_day_hours: number;
  full_day_hours: number;
  half_day_time: string;
  absent_time: string;
  weekend_days: string;
  holiday_rules?: string | null;
  attendance_rules?: string | null;
  updated_by_user_id?: number | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type BranchTimingCreationAttributes = Optional<
  BranchTimingAttributes,
  | 'id'
  | 'office_start_time'
  | 'office_end_time'
  | 'morning_clock_in_start'
  | 'morning_clock_in_end'
  | 'morning_clock_out_start'
  | 'morning_clock_out_end'
  | 'afternoon_clock_in_start'
  | 'afternoon_clock_in_end'
  | 'afternoon_clock_out_start'
  | 'afternoon_clock_out_end'
  | 'grace_period_minutes'
  | 'late_mark_time'
  | 'half_day_hours'
  | 'full_day_hours'
  | 'half_day_time'
  | 'absent_time'
  | 'weekend_days'
  | 'holiday_rules'
  | 'attendance_rules'
  | 'updated_by_user_id'
>;

export class BranchTiming
  extends Model<BranchTimingAttributes, BranchTimingCreationAttributes>
  implements BranchTimingAttributes
{
  public id!: number;
  public branch_id!: number;
  public office_start_time!: string;
  public office_end_time!: string;
  public morning_clock_in_start!: string;
  public morning_clock_in_end!: string;
  public morning_clock_out_start!: string;
  public morning_clock_out_end!: string;
  public afternoon_clock_in_start!: string;
  public afternoon_clock_in_end!: string;
  public afternoon_clock_out_start!: string;
  public afternoon_clock_out_end!: string;
  public grace_period_minutes!: number;
  public late_mark_time!: string;
  public half_day_hours!: number;
  public full_day_hours!: number;
  public half_day_time!: string;
  public absent_time!: string;
  public weekend_days!: string;
  public holiday_rules?: string | null;
  public attendance_rules?: string | null;
  public updated_by_user_id?: number | null;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;

  public static initModel(sequelize: Sequelize): typeof BranchTiming {
    BranchTiming.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        branch_id: { type: DataTypes.INTEGER, allowNull: false, unique: true },
        office_start_time: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '09:30' },
        office_end_time: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '18:30' },
        morning_clock_in_start: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '09:00' },
        morning_clock_in_end: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '09:30' },
        morning_clock_out_start: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '13:00' },
        morning_clock_out_end: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '13:30' },
        afternoon_clock_in_start: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '14:00' },
        afternoon_clock_in_end: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '14:15' },
        afternoon_clock_out_start: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '18:00' },
        afternoon_clock_out_end: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '18:30' },
        grace_period_minutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 15 },
        late_mark_time: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '09:45' },
        half_day_hours: { type: DataTypes.DECIMAL(4, 1), allowNull: false, defaultValue: 4.5 },
        full_day_hours: { type: DataTypes.DECIMAL(4, 1), allowNull: false, defaultValue: 9.0 },
        half_day_time: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '14:00' },
        absent_time: { type: DataTypes.STRING(10), allowNull: false, defaultValue: '11:00' },
        weekend_days: { type: DataTypes.STRING(50), allowNull: false, defaultValue: '[0,6]' },
        holiday_rules: { type: DataTypes.TEXT, allowNull: true },
        attendance_rules: { type: DataTypes.TEXT, allowNull: true },
        updated_by_user_id: { type: DataTypes.INTEGER, allowNull: true },
      },
      { sequelize, tableName: 'branch_timings', timestamps: true }
    );
    return BranchTiming;
  }
}

export default BranchTiming;
