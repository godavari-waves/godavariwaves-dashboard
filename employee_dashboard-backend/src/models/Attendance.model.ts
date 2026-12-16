import { Model, DataTypes, Sequelize, Optional } from 'sequelize';

export interface AttendanceAttributes {
  id: number;
  employee_id: number;
  date: string;
  clock_in?: Date | null;
  clock_out?: Date | null;
  afternoon_clock_in?: Date | null;
  afternoon_clock_out?: Date | null;
  shift_type?: 'Morning' | 'Afternoon' | null;
  four_punch_day?: boolean;
  morning_session_seconds?: number | null;
  afternoon_session_seconds?: number | null;
  working_minutes: number;
  working_hours: number;
  late_minutes: number;
  late_duration: string;
  status: 'Present' | 'Present (Afternoon Shift)' | 'Absent' | 'Late' | 'Half Day' | 'On Leave';
  notes?: string | null;
  is_corrected: boolean;
  is_approved: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export type AttendanceCreationAttributes = Optional<
  AttendanceAttributes,
  | 'id'
  | 'clock_in'
  | 'clock_out'
  | 'working_minutes'
  | 'working_hours'
  | 'late_minutes'
  | 'late_duration'
  | 'status'
  | 'notes'
  | 'is_corrected'
  | 'is_approved'
>;

export class Attendance
  extends Model<AttendanceAttributes, AttendanceCreationAttributes>
  implements AttendanceAttributes
{
  public id!: number;
  public employee_id!: number;
  public date!: string;
  public clock_in?: Date | null;
  public clock_out?: Date | null;
  public afternoon_clock_in?: Date | null;
  public afternoon_clock_out?: Date | null;
  public shift_type?: 'Morning' | 'Afternoon' | null;
  public four_punch_day?: boolean;
  public morning_session_seconds?: number | null;
  public afternoon_session_seconds?: number | null;
  public working_minutes!: number;
  public working_hours!: number;
  public late_minutes!: number;
  public late_duration!: string;
  public status!: 'Present' | 'Present (Afternoon Shift)' | 'Absent' | 'Late' | 'Half Day' | 'On Leave';
  public notes?: string | null;
  public is_corrected!: boolean;
  public is_approved!: boolean;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;

  public static initModel(sequelize: Sequelize): typeof Attendance {
    Attendance.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        employee_id: { type: DataTypes.BIGINT, allowNull: false },
        date: { type: DataTypes.DATEONLY, allowNull: false },
        clock_in: { type: DataTypes.DATE, allowNull: true },
        clock_out: { type: DataTypes.DATE, allowNull: true },
        afternoon_clock_in: { type: DataTypes.DATE, allowNull: true },
        afternoon_clock_out: { type: DataTypes.DATE, allowNull: true },
        shift_type: { type: DataTypes.ENUM('Morning', 'Afternoon'), allowNull: true },
        four_punch_day: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        morning_session_seconds: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
        afternoon_session_seconds: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
        working_minutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        working_hours: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
        late_minutes: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        late_duration: { type: DataTypes.STRING(64), allowNull: false, defaultValue: '0 Minutes' },
        status: {
          type: DataTypes.ENUM('Present', 'Present (Afternoon Shift)', 'Absent', 'Late', 'Half Day', 'On Leave'),
          allowNull: false,
          defaultValue: 'Present',
        },
        notes: { type: DataTypes.TEXT, allowNull: true },
        is_corrected: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        is_approved: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      },
      {
        sequelize,
        tableName: 'attendance',
        timestamps: true,
        indexes: [{ unique: true, fields: ['employee_id', 'date'] }],
      }
    );
    return Attendance;
  }
}

export default Attendance;
